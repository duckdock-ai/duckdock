export interface EditorHandle { flush: () => string }

export interface TypedParts {
  read: () => string;
  unchanged: (text: string) => boolean;
  emit: (text: string) => void;
  settle: () => void;
  later: (run: () => void) => () => void;
}

export interface TypedText extends EditorHandle { typed: () => void; pending: () => boolean }

export function typedText({ read, unchanged, emit, settle, later }: TypedParts): TypedText {
  let cancel: (() => void) | null = null;
  const stop = () => { cancel?.(); cancel = null; };
  const flush = () => {
    stop();
    const text = read();
    if (unchanged(text)) settle(); else emit(text);
    return text;
  };
  return { typed: () => { stop(); cancel = later(flush); }, flush, pending: () => cancel !== null };
}
