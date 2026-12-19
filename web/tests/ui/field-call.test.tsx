import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  callMode,
  Consent,
  updateTranscript,
  trackTranscript,
  QuickQuestions,
  CallKeys,
} from '@/features/field/companion-call';
import { Capture } from '@/features/field/capture';

describe('Companion call consent', () => {
  it('requires both a voice grant and shared storage for free conversation', () => {
    expect(callMode(true, 'postgres', false)).toBe('live');
    expect(callMode(true, 'browser', true)).toBe('guided');
    expect(callMode(false, 'postgres', true)).toBe('guided');
    expect(callMode(false, 'browser', false)).toBe('text');
  });
  it('never opens a microphone before an explicit choice and offers a typed path in every mode', () => {
    const start = vi.fn();
    const consent = (mode: 'live' | 'guided' | 'text') =>
      renderToStaticMarkup(<Consent mode={mode} start={start} />);
    for (const mode of ['live', 'guided', 'text'] as const)
      expect(consent(mode)).toContain('Instant text chat');
    expect(consent('guided')).toContain('transcription service');
    expect(consent('guided')).toContain('Start call');
    expect(consent('live')).toContain('English or French');
    expect(consent('live')).toContain('camera frames');
    expect(consent('live')).toContain('turn off the camera');
    expect(consent('text')).not.toContain('Start call');
    expect(start).not.toHaveBeenCalled();
  });
  it('blocks dictation controls during a call', () => {
    const openCapture = vi.fn();
    const html = renderToStaticMarkup(
      <Capture
        jobId="PLAN-2026-0001"
        blocked
        paired
        voice
        transcribe
        openCapture={openCapture}
        onText={vi.fn()}
        onBusy={vi.fn()}
      />,
    );
    const controls = html.match(/<(button|input)\b[^>]*>/g) ?? [];
    expect(controls).toHaveLength(1);
    for (const control of controls) expect(control).toContain('disabled');
    expect(openCapture).not.toHaveBeenCalled();
  });
});

describe('Short-lived transcript', () => {
  it('pins the end after new lines, controls appearing and a font reflow', () => {
    const viewport = { scrollTop: 0, scrollHeight: 300, clientHeight: 200 };
    const scroll = trackTranscript(viewport);
    scroll.follow();
    expect(viewport.scrollTop).toBe(100);
    viewport.clientHeight = 130;
    scroll.onScroll();
    scroll.follow();
    expect(viewport.scrollTop).toBe(170);
    viewport.scrollHeight = 420;
    scroll.follow();
    expect(viewport.scrollTop).toBe(290);
    viewport.clientHeight = 260;
    scroll.follow();
    expect(viewport.scrollTop).toBe(160);
  });
  it('follows new speech after an audio control has clamped the previous scroll offset', () => {
    const viewport = { scrollTop: 0, scrollHeight: 400, clientHeight: 160 };
    const scroll = trackTranscript(viewport);
    scroll.follow();
    viewport.scrollTop = 132;
    viewport.clientHeight = 268;
    viewport.scrollHeight = 520;
    scroll.onScroll();
    scroll.follow();
    expect(viewport.scrollTop).toBe(252);
  });
  it('lets the technician review earlier speech and resumes when they return to the end', () => {
    const viewport = { scrollTop: 0, scrollHeight: 400, clientHeight: 160 };
    const scroll = trackTranscript(viewport);
    scroll.follow();
    scroll.startReview();
    viewport.scrollTop = 100;
    scroll.onScroll();
    viewport.scrollHeight = 520;
    scroll.follow();
    expect(viewport.scrollTop).toBe(100);
    viewport.scrollTop = 359;
    scroll.onScroll();
    viewport.scrollHeight = 640;
    scroll.follow();
    expect(viewport.scrollTop).toBe(480);
  });
  it('replaces cumulative fragments even when speakers overlap and a final arrives late', () => {
    const draft = updateTranscript([], { speaker: 'guide', text: 'The work order', final: false });
    const interrupted = updateTranscript(draft, { speaker: 'user', text: 'When', final: false });
    const final = updateTranscript(interrupted, {
      speaker: 'guide',
      text: 'The 23 Nov work order',
      final: true,
    });
    const updated = updateTranscript(final, {
      speaker: 'user',
      text: 'When exactly?',
      final: false,
    });
    const duplicate = updateTranscript(updated, {
      speaker: 'guide',
      text: 'The 23 Nov work order',
      final: true,
    });
    expect(duplicate).toEqual([
      { id: expect.any(String), speaker: 'guide', text: 'The 23 Nov work order', final: true },
      { id: expect.any(String), speaker: 'user', text: 'When exactly?', final: false },
    ]);
    expect(duplicate[0].id).toBe(draft[0].id);
    expect(draft[0].text).toBe('The work order');
    const turn = updateTranscript(duplicate, {
      speaker: 'user',
      text: 'When exactly?',
      final: true,
    });
    expect(
      updateTranscript(turn, { speaker: 'guide', text: 'On 23 November.', final: true }),
    ).toHaveLength(3);
  });
  it('closes an utterance on an empty final without dropping the words already heard', () => {
    const partial = updateTranscript([], { speaker: 'user', text: 'Which part?', final: false });
    const closed = updateTranscript(partial, { speaker: 'user', text: '', final: true });
    expect(closed).toEqual([
      { id: partial[0].id, speaker: 'user', text: 'Which part?', final: true },
    ]);
    expect(updateTranscript(closed, { speaker: 'guide', text: ' ', final: false })).toBe(closed);
  });
  it('retains at most sixty recent utterances', () => {
    let lines: ReturnType<typeof updateTranscript> = [];
    for (let index = 0; index < 70; index++)
      lines = updateTranscript(lines, {
        speaker: index % 2 ? 'user' : 'guide',
        text: String(index),
        final: true,
      });
    expect(lines).toHaveLength(60);
    expect(lines[0].text).toBe('10');
    expect(lines.at(-1)?.text).toBe('69');
  });
});

describe('Companion follow-ups', () => {
  it('keeps real repeated answers after a completed turn but drops duplicate final events', () => {
    const answer = { speaker: 'guide', text: 'The 23 Nov work order.', final: true } as const;
    const first = updateTranscript([], answer);
    expect(updateTranscript(first, answer)).toBe(first);
    const repeat = updateTranscript(first, { speaker: 'user', text: 'Repeat', final: true });
    expect(updateTranscript(repeat, answer).map((line) => line.text)).toEqual([
      'The 23 Nov work order.',
      'Repeat',
      'The 23 Nov work order.',
    ]);
  });
  it('offers more detail in place of the first suggestion, keeping stock and contract', () => {
    const questions = [
      'Why check the return?',
      'Where is the part?',
      'Which contract covers this unit?',
    ];
    const prompts = (hasReply: boolean) =>
      renderToStaticMarkup(
        <QuickQuestions ask={vi.fn()} questions={questions} hasReply={hasReply} />,
      );
    expect(prompts(false)).toContain(questions[0]);
    const response = prompts(true);
    expect(response).not.toContain(questions[0]);
    expect(response).toContain('More details');
    expect(response).toContain(questions[1]);
    expect(response).toContain(questions[2]);
  });
  it('hides pause controls between replies without hiding the microphone', () => {
    const controls = (mode: 'text' | 'guided' | 'live', phase: 'listening' | 'thinking' | null) =>
      renderToStaticMarkup(
        <CallKeys
          mode={mode}
          phase={phase}
          muted={false}
          camera={false}
          toggleMute={vi.fn()}
          toggleCamera={vi.fn()}
          interrupt={vi.fn()}
        />,
      );
    expect(controls('text', 'listening')).toBe('');
    expect(controls('text', null)).toBe('');
    expect(controls('text', 'thinking')).toContain('Interrupt');
    expect(
      renderToStaticMarkup(
        <CallKeys
          mode="text"
          phase="listening"
          muted={false}
          camera={false}
          silent
          toggleSilent={vi.fn()}
          toggleMute={vi.fn()}
          toggleCamera={vi.fn()}
          interrupt={vi.fn()}
        />,
      ),
    ).toContain('Read aloud');
    for (const mode of ['live', 'guided'] as const) {
      expect(controls(mode, 'listening')).not.toContain('Interrupt');
      expect(controls(mode, 'listening')).toContain('Mute microphone');
    }
  });
  it('keeps interruption enabled when muted, with a camera only for a live call', () => {
    const controls = (mode: 'live' | 'guided' | 'text') =>
      renderToStaticMarkup(
        <CallKeys
          mode={mode}
          phase="speaking"
          muted
          camera={false}
          toggleMute={vi.fn()}
          toggleCamera={vi.fn()}
          interrupt={vi.fn()}
        />,
      );
    for (const mode of ['live', 'guided', 'text'] as const) {
      expect(controls(mode)).toContain('Interrupt');
      expect(controls(mode)).not.toContain('disabled');
    }
    expect(controls('live')).toContain('Turn on camera');
    expect(controls('guided')).toContain('Unmute');
    expect(controls('guided')).not.toContain('camera');
    expect(controls('text')).not.toContain('Unmute');
  });
});
