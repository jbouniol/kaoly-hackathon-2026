import 'server-only';
import { inputSchema } from '@/contracts/http';
import { jobIdSchema } from '@/contracts/snapshot';
import { quota } from '@/server/limits';
import { ApiError, getJob, parse, type ApiContext } from '@/server/session';
import { recordUsage } from '@/server/store';
import { enabledModels } from './capabilities';
import { attempt, client, requestOptions, serverUsage } from './provider';

const maxBytes = 3_000_000;
const multipartLimit = maxBytes + 8192;
const sampleRate = 16_000;
const bytesPerSecond = sampleRate * 2;
const maxSeconds = 45;

const oversized = () => new ApiError(413, 'too_large', 'Keep your voice note under 45 seconds.');
const invalid = () =>
  new ApiError(422, 'invalid_audio', 'Could not read the recording. Try again or type your note.');

async function readNote(request: Request) {
  const contentType = request.headers.get('content-type');
  if (!request.body || !contentType?.toLowerCase().startsWith('multipart/form-data;'))
    throw invalid();
  if (Number(request.headers.get('content-length')) > multipartLimit) throw oversized();
  let bytes = 0;
  // Check the actual bytes too: chunked requests may not include Content-Length.
  const stream = request.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        if (bytes > multipartLimit) throw oversized();
        controller.enqueue(chunk);
      },
    }),
  );
  const form = await new Response(stream, { headers: { 'Content-Type': contentType } })
    .formData()
    .catch(() => {
      throw bytes > multipartLimit ? oversized() : invalid();
    });
  const file = form.get('audio');
  if ([...form.keys()].length !== 2 || !(file instanceof File) || file.type !== 'audio/wav')
    throw invalid();
  if (file.size > maxBytes) throw oversized();
  const job = getJob(parse(jobIdSchema, form.get('jobId')));
  const audio = Buffer.from(await file.arrayBuffer());
  const seconds = waveDuration(audio);
  return { audio, seconds, job };
}

// Only the canonical mono, 16-bit PCM WAV produced by the worklet is accepted.
function waveDuration(audio: Buffer) {
  const payload = audio.length - 44;
  if (payload > maxSeconds * bytesPerSecond) throw oversized();
  if (
    payload <= 0 ||
    payload % 2 !== 0 ||
    audio.toString('latin1', 0, 4) !== 'RIFF' ||
    audio.readUInt32LE(4) !== audio.length - 8 ||
    audio.toString('latin1', 8, 16) !== 'WAVEfmt ' ||
    audio.readUInt32LE(16) !== 16 ||
    audio.readUInt16LE(20) !== 1 ||
    audio.readUInt16LE(22) !== 1 ||
    audio.readUInt32LE(24) !== sampleRate ||
    audio.readUInt32LE(28) !== bytesPerSecond ||
    audio.readUInt16LE(32) !== 2 ||
    audio.readUInt16LE(34) !== 16 ||
    audio.toString('latin1', 36, 40) !== 'data' ||
    audio.readUInt32LE(40) !== payload
  )
    throw invalid();
  return payload / bytesPerSecond;
}

export async function transcribe(ctx: ApiContext) {
  const model = enabledModels().transcribe;
  const unavailable = new ApiError(
    503,
    'transcription_unavailable',
    'Dictation unavailable. Type your note instead.',
    true,
  );
  if (!model || !ctx.meta.capabilities.transcribe) throw unavailable;
  const { audio, seconds, job } = await readNote(ctx.request);
  await quota(ctx, 'transcribe');
  const result = await attempt('transcribe', async () => {
    const ai = await client('v1beta');
    return ai.interactions.create(
      {
        model,
        store: false,
        automatic_continuation: false,
        input: [{ type: 'audio', data: audio.toString('base64'), mime_type: 'audio/wav' }],
        generation_config: {
          transcription_config: {
            language_codes: ['en-US', 'fr-FR'],
            custom_vocabulary: [
              job.asset.brand,
              job.asset.type,
              'HVAC',
              'commercial kitchen',
              'refrigerant charge',
              'leak test',
              'froid commercial',
              'cuisine professionnelle',
              'charge fluide',
              'contrôle étanchéité',
            ].filter(Boolean),
            mode: { type: 'verbatim' },
          },
        },
      },
      {
        ...requestOptions,
        signal: AbortSignal.any([ctx.request.signal, AbortSignal.timeout(10_000)]),
      },
    );
  });
  if (!result) throw unavailable;
  const usage = serverUsage(ctx.meta.requestId, model, result, seconds);
  await recordUsage(ctx, usage);
  if (result.status !== 'completed') throw unavailable;
  const text = inputSchema.shape.text.safeParse(result.output_text);
  if (!text.success) throw invalid();
  return { text: text.data, usage, source: 'voice' };
}
