import { HarError } from './json.ts';
import { type Answer, isAsk } from './messages.ts';
import { clean } from './run.ts';

function say(answer: Answer): void {
  postMessage(answer);
}

addEventListener('message', async (event: MessageEvent<unknown>) => {
  if (!isAsk(event.data)) {
    return;
  }
  const { file, choices, reveal, collect } = event.data;
  try {
    const { output, summary, revealed } = await clean(file.stream(), {
      choices,
      reveal,
      ...(collect !== undefined && { collect }),
      progress: (bytes) => say({ type: 'progress', bytes }),
    });
    say({ type: 'done', output, summary, revealed: [...revealed] });
  } catch (error) {
    say({
      type: 'error',
      message: error instanceof HarError ? error.message : 'the file could not be read',
    });
  }
});
