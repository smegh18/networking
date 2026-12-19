// Minimal Server-Sent Events reader over XMLHttpRequest: React Native has no EventSource, and RN's
// XHR delivers partial responseText while a progress/readystate handler is set. Reconnects on drop.
type Handlers = Record<string, (data: string) => void>;
const MAX_BUFFER = 4 * 1024 * 1024; // responseText keeps growing; reopen past this

export function openSse(url: string, handlers: Handlers) {
  let xhr: XMLHttpRequest | null = null;
  let closed = false;
  let retry = 1000;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const start = () => {
    if (closed) return;
    const x = new XMLHttpRequest();
    xhr = x;
    let seen = 0;
    let partial = '';
    const read = () => {
      const text = x.responseText || '';
      if (text.length <= seen) return;
      retry = 1000;
      partial += text.slice(seen);
      seen = text.length;
      const blocks = partial.split('\n\n');
      partial = blocks.pop() || '';
      for (const block of blocks) {
        let event = 'message';
        const data: string[] = [];
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
        }
        handlers[event]?.(data.join('\n'));
      }
      if (seen > MAX_BUFFER) { x.abort(); reconnect(0); }
    };
    x.onprogress = read;
    x.onreadystatechange = () => {
      if (x.readyState === 3) read();
      if (x.readyState === 4) { read(); if (xhr === x) reconnect(retry); }
    };
    x.onerror = () => { if (xhr === x) reconnect(retry); };
    x.open('GET', url);
    x.setRequestHeader('Accept', 'text/event-stream');
    x.send();
  };
  const reconnect = (delay: number) => {
    if (closed) return;
    xhr = null;
    if (timer) clearTimeout(timer);
    timer = setTimeout(start, delay);
    retry = Math.min(retry * 2, 30000);
  };
  start();
  return {
    close() {
      closed = true;
      if (timer) clearTimeout(timer);
      const x = xhr;
      xhr = null;
      x?.abort();
    },
  };
}
