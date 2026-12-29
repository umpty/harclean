import type { Choices, Collect, Field } from './context.ts';
import { type Answer, isAnswer } from './messages.ts';
import type { Summary } from './run.ts';
import { looksSecret } from './secret.ts';
import './trusted.ts';
import Work from './work.ts?worker&inline';

function find<T extends Element>(selector: string, type: new () => T): T {
  const element = document.querySelector(selector);
  if (!(element instanceof type)) {
    throw new Error(`the page has no ${selector}`);
  }
  return element;
}

const input = find('#file', HTMLInputElement);
const state = find('#state', HTMLParagraphElement);
const result = find('#result', HTMLElement);
const headline = find('#headline', HTMLHeadingElement);
const facts = find('#facts', HTMLElement);
const choiceGroup = find('#choice-group', HTMLElement);
const choiceList = find('#choices', HTMLUListElement);
const fieldGroup = find('#field-group', HTMLElement);
const fieldBody = find('#fields tbody', HTMLTableSectionElement);
const times = find('#times', HTMLInputElement);
const download = find('#download', HTMLAnchorElement);
const finalBox = find('#final', HTMLParagraphElement);
const confirm = find('#confirm', HTMLElement);
const confirmTitle = find('#confirm-title', HTMLHeadingElement);
const confirmList = find('#confirm-list', HTMLUListElement);
const confirmWarning = find('#confirm-warning', HTMLParagraphElement);
const confirmKeep = find('#confirm-keep', HTMLButtonElement);
const confirmCancel = find('#confirm-cancel', HTMLButtonElement);

type Done = Extract<Answer, { readonly type: 'done' }>;

let file: File | undefined;
let worker: Worker | undefined;
let link: string | undefined;
let keepHeaders: readonly string[] = [];
let keepQuery: readonly string[] = [];
let pending: Collect | undefined;
const kept = new Map<string, readonly string[]>();
const shown = new Map<number, string>();

const number = new Intl.NumberFormat('en');

function size(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}

function element(tag: string, text = '', ...children: Node[]): HTMLElement {
  const made = document.createElement(tag);
  made.textContent = text;
  made.append(...children);
  return made;
}

function button(label: string, action: () => void, description: string): HTMLButtonElement {
  const made = document.createElement('button');
  made.type = 'button';
  made.className = 'small';
  made.textContent = label;
  made.setAttribute('aria-label', `${label} ${description}`);
  made.addEventListener('click', action);
  return made;
}

function choices(): Choices {
  return { keepHeaders, keepQuery, realTimes: times.checked };
}

function say(text: string): void {
  state.textContent = text;
}

/** Takes the download away at once, so that no result of before a change can be downloaded. */
function withdraw(): void {
  if (link !== undefined) {
    URL.revokeObjectURL(link);
    link = undefined;
  }
  download.removeAttribute('href');
  finalBox.hidden = true;
}

function launch(reveal: readonly number[], collect?: Collect): void {
  if (file === undefined) {
    return;
  }
  withdraw();
  worker?.terminate();
  const current = new Work();
  worker = current;
  current.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (isAnswer(event.data)) {
      arrived(event.data);
    }
  });
  current.addEventListener('error', () => failed('the file could not be read'));
  say('Reading');
  current.postMessage({
    type: 'run',
    file,
    choices: choices(),
    reveal,
    ...(collect !== undefined && { collect }),
  });
}

function failed(message: string): void {
  worker?.terminate();
  worker = undefined;
  result.hidden = true;
  withdraw();
  say(message);
}

function arrived(answer: Answer): void {
  if (answer.type === 'progress') {
    say(`Reading ${size(answer.bytes)}`);
  } else if (answer.type === 'error') {
    failed(answer.message);
  } else {
    worker?.terminate();
    worker = undefined;
    show(answer);
  }
}

function row(name: string, value: string): HTMLElement[] {
  return [element('dt', name), element('dd', value)];
}

function list(items: readonly (readonly [string, number])[]): HTMLElement {
  const out = element('ul');
  out.className = 'rows';
  for (const [name, count] of items) {
    out.append(element('li', '', element('span', name), element('span', number.format(count))));
  }
  return out;
}

function group(title: string, items: readonly (readonly [string, number])[]): HTMLElement {
  const section = element('div', '', element('h3', title), list(items));
  section.className = 'group';
  return section;
}

function renderFacts(summary: Summary): void {
  const hidden = summary.hidden.reduce((sum, [, count]) => sum + count, 0);
  const rows = [
    ...row(
      'Kept',
      `method, status, timings, ${number.format(summary.keptHeaderValues)} known header values`,
    ),
    ...row('Hidden', `${number.format(hidden)} values`),
    ...row('Sizes', 'rounded up to a power of two'),
    ...row(
      'Equal values',
      summary.commonest.label === 0
        ? 'none'
        : `<v${summary.commonest.label}> occurs in ${number.format(summary.commonest.requests)} requests`,
    ),
    ...row('Bodies', `shape only, ${number.format(summary.shaped)} values`),
    ...row('Times', times.checked ? 'real' : 'relative'),
    ...row(
      'Read again',
      `${number.format(summary.checked - summary.failures)} of ${number.format(summary.checked)} requests`,
    ),
    ...row('Not checked', summary.notRead.join('; ')),
    ...row('Next', 'Sign out of every session in the original'),
  ];
  facts.replaceChildren(...rows);
  const old = result.querySelectorAll('[data-kinds]');
  for (const node of old) {
    node.remove();
  }
  const hiddenGroup = group('Hidden', summary.hidden);
  const removedGroup = group('Removed', summary.removed);
  hiddenGroup.dataset['kinds'] = '';
  removedGroup.dataset['kinds'] = '';
  facts.after(hiddenGroup, removedGroup);
}

function choiceItem(kind: string, name: string, remove: () => void): HTMLElement {
  const values = kept.get(`${kind} ${name}`) ?? [];
  const secret = values.some((value) => looksSecret(name, value));
  const text = `${kind} ${name}: ${values.length === 0 ? 'all values' : values.join(', ')}${secret ? ' (looks like a secret)' : ''}`;
  return element('li', '', element('span', text), button('Remove', remove, `${kind} ${name}`));
}

function renderChoices(): void {
  const items = [
    ...keepHeaders.map((name) =>
      choiceItem('header', name, () => {
        keepHeaders = keepHeaders.filter((other) => other !== name);
        kept.delete(`header ${name}`);
        launch([]);
      }),
    ),
    ...keepQuery.map((name) =>
      choiceItem('query', name, () => {
        keepQuery = keepQuery.filter((other) => other !== name);
        kept.delete(`query ${name}`);
        launch([]);
      }),
    ),
    ...(times.checked
      ? [
          element(
            'li',
            '',
            element('span', 'real times'),
            button(
              'Remove',
              () => {
                times.checked = false;
                shown.clear();
                launch([]);
              },
              'real times',
            ),
          ),
        ]
      : []),
  ];
  choiceList.replaceChildren(...items);
  choiceGroup.hidden = items.length === 0;
}

function renderConfirm(summary: Summary): void {
  if (pending === undefined) {
    confirm.hidden = true;
    return;
  }
  const { kind, name } = pending;
  const values = summary.collected;
  confirmTitle.textContent = `Keep ${kind} ${name}`;
  confirmList.replaceChildren(
    ...values.map((item) =>
      element(
        'li',
        '',
        element('span', item.value),
        element('span', `${item.where}, ${number.format(item.requests)} requests`),
      ),
    ),
  );
  if (values.length === 0) {
    confirmList.replaceChildren(element('li', '', element('span', 'no values')));
  }
  const secrets = values.filter((item) => looksSecret(name, item.value)).length;
  confirmWarning.textContent =
    secrets > 0 ? `${secrets} of ${values.length} values look like a secret` : '';
  confirm.hidden = false;
}

function renderField(field: Field): HTMLTableRowElement {
  const out = document.createElement('tr');
  const original = field.label > 0 ? shown.get(field.label) : field.name;
  const name = element('td', original ?? field.name);
  name.className = 'code';
  const actions = element('td');
  const description = `${field.kind} ${original ?? field.name}`;
  if (original === undefined) {
    actions.append(button('Show', () => launch([...shown.keys(), field.label]), description));
  } else if (field.kind !== 'cookie') {
    actions.append(
      button(
        'Keep',
        () => {
          pending =
            field.kind === 'header'
              ? { kind: 'header', name: original.toLowerCase() }
              : { kind: 'query', name: original };
          launch([], pending);
        },
        `${description} everywhere`,
      ),
    );
  }
  out.append(element('td', field.kind), name, element('td', number.format(field.count)), actions);
  return out;
}

function show(answer: Done): void {
  const { summary } = answer;
  for (const [label, value] of answer.revealed) {
    shown.set(label, value);
  }
  headline.textContent = `${file?.name ?? ''}   ${number.format(summary.entries)} requests   ${size(summary.bytesIn)} -> ${size(summary.bytesOut)}`;
  if (link !== undefined) {
    URL.revokeObjectURL(link);
  }
  link = URL.createObjectURL(answer.output);
  download.href = link;
  finalBox.hidden = false;
  renderFacts(summary);
  renderChoices();
  renderConfirm(summary);
  fieldBody.replaceChildren(...summary.fields.map(renderField));
  fieldGroup.hidden = summary.fields.length === 0;
  result.hidden = false;
  say(`Clean, ${number.format(summary.entries)} requests`);
}

input.addEventListener('change', () => {
  file = input.files?.[0];
  keepHeaders = [];
  keepQuery = [];
  kept.clear();
  pending = undefined;
  times.checked = false;
  confirm.hidden = true;
  shown.clear();
  result.hidden = true;
  launch([]);
});

times.addEventListener('change', () => {
  shown.clear();
  launch([]);
});

confirmKeep.addEventListener('click', () => {
  if (pending === undefined) {
    return;
  }
  const { kind, name } = pending;
  const values = [...confirmList.querySelectorAll('li > span:first-child')].map(
    (node) => node.textContent ?? '',
  );
  kept.set(`${kind} ${name}`, values);
  if (kind === 'header') {
    keepHeaders = [...new Set([...keepHeaders, name])];
  } else {
    keepQuery = [...new Set([...keepQuery, name])];
  }
  pending = undefined;
  confirm.hidden = true;
  shown.clear();
  launch([]);
});

confirmCancel.addEventListener('click', () => {
  pending = undefined;
  confirm.hidden = true;
});
