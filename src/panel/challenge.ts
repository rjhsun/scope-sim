import { CHALLENGES, reveal } from '../challenges/challenges';
import type { Challenge, Task } from '../challenges/challenges';
import { judge } from '../challenges/judge';
import type { Context, Verdict } from '../challenges/judge';
import { $, el } from './dom';

export interface ChallengeActions {
  /** Hide the values of a task in the boards and show its board. Null goes back to the usual parts. */
  begin: (start: { task: Task; challenge: Challenge } | null) => void;
  /** Bench and scope at the moment of a check. */
  context: () => Context;
}

/** The card that picks a challenge, takes the answers and checks them. The result starts the current one over. */
export function buildChallenge({ begin, context }: ChallengeActions): () => void {
  const picker = $<HTMLSelectElement>('challenge-pick');
  const body = $('challenge-body');
  const start = [...body.childNodes];
  let current: { task: Task; challenge: Challenge } | null = null;
  const solved = new Set<number>();
  const names = CHALLENGES.map(({ title }, i) => el('option', { value: String(i) }, `${i + 1}. ${title}`));
  picker.append(el('option', { value: '' }, 'Start here'), ...names);

  function open(): void {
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
      verdict.scrollIntoView({ block: 'nearest' });
    };
    const inputs = task.fields.map(({ options, example }) => (options
      ? el('select', {}, el('option', { value: '' }, 'Choose'), ...options.map((name) => el('option', {}, name)))
      : el('input', { autocomplete: 'off', placeholder: example, spellcheck: false, enterKeyHint: 'done' })));
    const form = el('form', {},
      el('p', {}, task.text),
      ...task.fields.map(({ label, unit }, i) => el('label', { className: 'field' }, el('span', {}, label), inputs[i]!, el('span', {}, unit))),
      el('div', { className: 'actions' },
        el('button', { type: 'submit', className: 'main' }, 'Check'),
        el('button', { type: 'button', onclick: () => say({ good: true, text: reveal(task) }) }, 'Show answer'),
        el('button', { type: 'button', onclick: open, title: 'Start over with new values' }, 'New')),
      verdict);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const now = context();
      const found = task.inspect ? task.inspect(now.bench) : judge(task.fields, inputs.map(({ value }) => value), now);
      inputs.forEach((input, i) => { input.ariaInvalid = String(found.field === i); });
      if (!found.good) {
        say(found);
        if (found.field !== undefined) inputs[found.field]!.focus({ preventScroll: true });
        return;
      }
      say({ good: true, text: `Correct. ${reveal(task)}` });
      solved.add(index);
      names[index]!.textContent = `${index + 1}. ${CHALLENGES[index]!.title} ✓`;
    });
    body.replaceChildren(form);
    $('challenge').scrollTop = 0;
  }
  picker.addEventListener('change', open);
  return () => begin(current);
}
