import type { Choices, Collect, Field, Keep } from './context.ts';
import { type Answer, isAnswer } from './messages.ts';
import type { Summary } from './run.ts';
import { looksSecret } from './secret.ts';
import { plural, readable } from './show.ts';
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
const confirmInfo = find('#confirm-info', HTMLParagraphElement);
const confirmWarning = find('#confirm-warning', HTMLParagraphElement);
const confirmPager = find('#confirm-pager', HTMLParagraphElement);
const confirmKeep = find('#confirm-keep', HTMLButtonElement);
const confirmCancel = find('#confirm-cancel', HTMLButtonElement);

type Done = Extract<Answer, { readonly type: 'done' }>;

let file: File | undefined;
let worker: Worker | undefined;
let link: string | undefined;
type Item = Summary['collected'][number];

type Panel = {
  readonly kind: Collect['kind'];
  readonly name: string;
  readonly items: readonly Item[];
  readonly total: number;
  page: number;
  readonly opened: Set<Item>;
};

const pageSize = 20;
const shortest = 200;
const kept = { header: new Map<string, Set<string>>(), query: new Map<string, Set<string>>() };
let panel: Panel | undefined;
let run = 0;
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

function keeps(map: ReadonlyMap<string, ReadonlySet<string>>): Keep[] {
  return [...map].map(([name, values]) => ({ name, values: [...values] }));
}

function choices(): Choices {
  return {
    keepHeaders: keeps(kept.header),
    keepQuery: keeps(kept.query),
    realTimes: times.checked,
  };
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
  run += 1;
  const mine = run;
  withdraw();
  panel = undefined;
  confirm.hidden = true;
  confirmKeep.onclick = null;
  worker?.terminate();
  worker = undefined;
  if (file === undefined) {
    return;
  }
  const current = new Work();
  worker = current;
  current.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (isAnswer(event.data) && mine === run) {
      arrived(event.data);
    }
  });
  current.addEventListener('error', () => {
    if (mine === run) {
      failed('the file could not be read');
    }
  });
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
        : `<v${summary.commonest.label}> occurs in ${plural(summary.commonest.requests, 'request')}`,
    ),
    ...row('Bodies', `shape only, ${number.format(summary.shaped)} values`),
    ...row('Times', times.checked ? 'real' : 'relative'),
    ...row(
      'Read again',
      `${number.format(summary.checked - summary.failures)} of ${plural(summary.checked, 'request')}`,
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

function choiceItem(
  kind: 'header' | 'query',
  name: string,
  values: ReadonlySet<string>,
): HTMLElement {
  const secret = [...values].some((value) => looksSecret(name, value));
  const text = `${kind} ${name}: ${[...values].map(readable).join(', ')}${secret ? ' (looks like a secret)' : ''}`;
  return element(
    'li',
    '',
    element('span', text),
    button(
      'Remove',
      () => {
        kept[kind].delete(name);
        launch([]);
      },
      `${kind} ${name}`,
    ),
  );
}

function renderChoices(): void {
  const items = [
    ...[...kept.header].map(([name, values]) => choiceItem('header', name, values)),
    ...[...kept.query].map(([name, values]) => choiceItem('query', name, values)),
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

const cutOff = (item: Item, current: Panel): boolean =>
  item.whole && item.value.length > shortest && !current.opened.has(item);

/** Keeps exactly these values, the ones that are on the screen, and nothing else. */
function keepThese(current: Panel, items: readonly Item[]): void {
  if (panel !== current) {
    return;
  }
  const values = items.filter((item) => item.whole).map((item) => item.value);
  const known = kept[current.kind].get(current.name) ?? new Set<string>();
  kept[current.kind].set(current.name, new Set([...known, ...values]));
  shown.clear();
  launch([]);
}

function renderRow(current: Panel, item: Item): HTMLElement {
  const text = !item.whole
    ? `${readable(item.value)} ... (${number.format(item.length)} characters)`
    : cutOff(item, current)
      ? `${readable(item.value.slice(0, shortest))} ... (${number.format(item.length)} characters)`
      : readable(item.value);
  const where = `${item.where}, ${plural(item.requests, 'request')}`;
  const actions = element('span');
  if (!item.whole) {
    actions.append(element('span', 'too long to keep'));
  } else {
    actions.append(
      cutOff(item, current)
        ? element('span', 'cut off, open to see')
        : button('Keep', () => keepThese(current, [item]), 'this value'),
    );
    if (item.value.length > shortest && !current.opened.has(item)) {
      actions.append(
        button(
          'Open',
          () => {
            current.opened.add(item);
            renderPanel();
          },
          'value in full',
        ),
      );
    }
  }
  const row = element('li', '', element('span', text), element('span', where), actions);
  row.className = 'value';
  return row;
}

function renderPanel(): void {
  const current = panel;
  if (current === undefined) {
    confirm.hidden = true;
    return;
  }
  const { kind, name, items, total } = current;
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const start = current.page * pageSize;
  const rows = items.slice(start, start + pageSize);
  confirmTitle.textContent = `Keep ${kind} ${name}`;
  confirmInfo.textContent =
    items.length === 0
      ? 'no values'
      : `${plural(total, 'value')}${total > items.length ? `, ${number.format(items.length)} can be shown` : ''}, page ${current.page + 1} of ${pages}`;
  confirmList.replaceChildren(...rows.map((item) => renderRow(current, item)));
  const secrets = rows.filter((item) => looksSecret(name, item.value)).length;
  confirmWarning.textContent =
    secrets > 0 ? `${secrets} of ${rows.length} values on this page look like a secret` : '';
  const hidden = rows.some((item) => cutOff(item, current));
  const keepable = rows.filter((item) => item.whole);
  confirmKeep.textContent = hidden
    ? 'Keep: cut off, open to see'
    : `Keep these ${number.format(keepable.length)}`;
  confirmKeep.disabled = hidden || keepable.length === 0;
  confirmKeep.onclick = () => keepThese(current, rows);
  const buttons: HTMLButtonElement[] = [];
  if (current.page > 0) {
    buttons.push(
      button(
        'Previous',
        () => {
          current.page -= 1;
          renderPanel();
        },
        'page',
      ),
    );
  }
  if (current.page + 1 < pages) {
    buttons.push(
      button(
        'Next',
        () => {
          current.page += 1;
          renderPanel();
        },
        'page',
      ),
    );
  }
  confirmPager.replaceChildren(...buttons);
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
        () =>
          launch(
            [],
            field.kind === 'header'
              ? { kind: 'header', name: original.toLowerCase() }
              : { kind: 'query', name: original },
          ),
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
  headline.textContent = `${file?.name ?? ''}   ${plural(summary.entries, 'request')}   ${size(summary.bytesIn)} -> ${size(summary.bytesOut)}`;
  if (link !== undefined) {
    URL.revokeObjectURL(link);
  }
  link = URL.createObjectURL(answer.output);
  download.href = link;
  finalBox.hidden = false;
  renderFacts(summary);
  renderChoices();
  const { collectedFor } = summary;
  panel =
    collectedFor === undefined
      ? undefined
      : {
          kind: collectedFor.kind,
          name: collectedFor.name,
          items: summary.collected,
          total: summary.collectedTotal,
          page: 0,
          opened: new Set(),
        };
  renderPanel();
  if (panel !== undefined) {
    confirmTitle.focus();
    confirmTitle.scrollIntoView({ block: 'start' });
  }
  fieldBody.replaceChildren(...summary.fields.map(renderField));
  fieldGroup.hidden = summary.fields.length === 0;
  result.hidden = false;
  say(`Clean, ${plural(summary.entries, 'request')}`);
}

input.addEventListener('change', () => {
  file = input.files?.[0];
  kept.header.clear();
  kept.query.clear();
  times.checked = false;
  shown.clear();
  result.hidden = true;
  launch([]);
  if (file === undefined) {
    say('');
  }
});

times.addEventListener('change', () => {
  shown.clear();
  launch([]);
});

confirmCancel.addEventListener('click', () => {
  panel = undefined;
  confirm.hidden = true;
});
