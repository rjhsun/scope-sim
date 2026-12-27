import { CHALLENGES } from '../challenges/challenges';
import type { Challenge, Task } from '../challenges/challenges';
import { judge, show } from '../challenges/judge';
import type { Context, Verdict } from '../challenges/judge';
import { $, el, watch } from './dom';

export interface ChallengeActions {
  /** Hide the values of a task in the boards and show its board. Null goes back to the usual parts. */
  begin: (start: { task: Task; challenge: Challenge } | null) => void;
  /** Show what the drawing of the probe left out, once the answer is known. */
  reveal: () => void;
  /** Bench and scope at the moment of a check. */
  context: () => Context;
}

/** The card that picks a challenge, takes the answers and checks them. The result starts the current one over. */
export function buildChallenge({ begin, reveal: showScrew, context }: ChallengeActions): () => void {
  const picker = $<HTMLSelectElement>('challenge-pick');
  const body = $('challenge-body');
  const start = [...body.childNodes];
  let current: { task: Task; challenge: Challenge } | null = null;
  const solved = new Set<number>();
  const names = CHALLENGES.map(({ title }, i) => el('option', { value: String(i) }, `${i + 1}. ${title}`));
  picker.append(el('option', { value: '' }, 'Start here'), ...names);

  /** Takes back a hint about the bench once the bench has changed. */
  let recheck = () => {};
  watch(() => recheck());

  function open(): void {
    recheck = () => {};
    const index = picker.value === '' ? null : Number(picker.value);
    const challenge = index === null ? null : CHALLENGES[index]!;
    current = challenge && { challenge, task: challenge.draw(Math.random) };
    begin(current);
    if (!current || index === null) { body.replaceChildren(...start); return; }
    const { task } = current;

    const verdict = el('p', { id: 'verdict', role: 'status' });
    const say = ({ good, text }: Verdict) => {
      verdict.textContent = text;
      verdict.className = good ? 'good' : 'off';
      if (text) verdict.scrollIntoView({ block: 'nearest' });
    };
    const quiet = () => { if (verdict.className === 'off') say({ good: false, text: '' }); };
    const inputs = task.fields.map(({ options, example }) => (options
      ? el('select', {}, el('option', { value: '' }, 'Choose'), ...options.map((name) => el('option', {}, name)))
      : el('input', { autocomplete: 'off', placeholder: example, spellcheck: false, enterKeyHint: 'done' })));
    // An old hint must not stand beside a new answer.
    for (const input of inputs) input.addEventListener('input', () => { input.ariaInvalid = 'false'; quiet(); });
    const check = el('button', { type: 'submit', className: 'main' }, 'Check');
    const answer = el('button', { type: 'button', onclick: () => { say({ good: false, text: '' }); reveal(); } }, 'Show answer');
    const again = el('button', { type: 'button', title: 'Start over with new values', onclick: () => {
      open();
      body.querySelector<HTMLElement>('.again')?.focus({ preventScroll: true });
    } }, 'New');
    again.classList.add('again');
    const rows = task.fields.map(({ label, unit }, i) => el('label', { className: 'field' }, el('span', {}, label), inputs[i]!, el('span', {}, unit)));
    const setup = el('p', { hidden: true }, el('b', {}, 'One good setup. '), task.setup);
    const goal = el('p', {}, task.text);
    const form = el('form', {}, goal, ...rows, el('div', { className: 'actions' }, check, answer, again), verdict, setup);
    /** Put the true values in place of the answers. A task without fields can still be checked. */
    function reveal(): void {
      const held = form.contains(document.activeElement);
      showScrew();
      rows.forEach((row, i) => row.replaceWith(el('p', { className: 'truth' }, el('span', {}, task.fields[i]!.label), el('b', {}, show(task.fields[i]!)))));
      answer.remove();
      // The labels beside the values say enough, and the setup needs the room.
      if (rows.length) { check.remove(); goal.remove(); }
      setup.hidden = false;
      if (held) again.focus({ preventScroll: true });
      $('challenge').scrollTop = 0;
    }
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const now = context();
      const found = task.inspect ? task.inspect(now.bench) : judge(task.fields, inputs.map(({ value }) => value), now);
      inputs.forEach((input, i) => { input.ariaInvalid = String(found.field === i); });
      if (!found.good) {
        say(found);
        if (task.inspect) {
          const seen = JSON.stringify(now.bench.probes);
          recheck = () => { if (JSON.stringify(now.bench.probes) !== seen) quiet(); };
        }
        if (found.field !== undefined) inputs[found.field]!.focus({ preventScroll: true });
        return;
      }
      say(found);
      reveal();
      solved.add(index);
      names[index]!.textContent = `${index + 1}. ${CHALLENGES[index]!.title} ✓`;
    });
    body.replaceChildren(form);
    $('challenge').scrollTop = 0;
  }
  picker.addEventListener('change', open);
  return () => begin(current);
}
