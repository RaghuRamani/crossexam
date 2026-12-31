import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { Sym } from "./icons";

/* Alerts and toasts can be raised from anywhere, so they live outside React. */

interface Question {
  title: string;
  text?: string;
  ok?: string;
  /** Leave out for a plain notice with one button. */
  cancel?: string | null;
  danger?: boolean;
}
interface Showing {
  question: (Question & { answer: (yes: boolean) => void }) | null;
  toast: { id: number; text: string; undo?: () => unknown } | null;
}
let showing: Showing = { question: null, toast: null };
const listeners = new Set<() => void>();
const show = (x: Partial<Showing>) => {
  showing = { ...showing, ...x };
  listeners.forEach((l) => l());
};

export const ask = (q: Question) => new Promise<boolean>((answer) => show({ question: { ...q, answer } }));
export const tell = (e: unknown) => ask({ title: "That did not work", text: e instanceof Error ? e.message : String(e), cancel: null });

/** Runs something and says so if it fails. Returns whether it worked. */
export async function attempt(work: () => unknown): Promise<boolean> {
  try {
    await work();
    return true;
  } catch (e) {
    void tell(e);
    return false;
  }
}

let timer: ReturnType<typeof setTimeout>;
export function say(text: string, undo?: () => unknown) {
  clearTimeout(timer);
  show({ toast: { id: Date.now(), text, undo } });
  timer = setTimeout(() => show({ toast: null }), undo ? 8000 : 3500);
}

export const copy = (text: string) =>
  navigator.clipboard.writeText(text).then(() => say("Copied"), () => void prompt("Copy this:", text));

export function Overlays() {
  const { question, toast } = useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => showing);
  return (
    <>
      {question && <Alert key={question.title} {...question} />}
      <div className="toasts" role="status">
        {toast && (
          <div className="toast" key={toast.id}>
            <Sym name="pass" /><span>{toast.text}</span>
            {toast.undo && <button type="button" onClick={() => { show({ toast: null }); void attempt(toast.undo!); }}>Undo</button>}
          </div>
        )}
      </div>
    </>
  );
}

/** A native dialog opens above everything, keeps focus inside and gives it back afterwards. */
function useModal() {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    // The browser goes to the first thing it finds. Better is the box a dialog is about or, with nothing to fill in, its main button.
    d.querySelector<HTMLElement>(d.querySelector("input, textarea, select") ? "[data-first]" : ".btn.go:enabled")?.focus();
    return () => d.close();
  }, []);
  return ref;
}

function Alert({ title, text, ok = "OK", cancel = "Cancel", danger, answer }: NonNullable<Showing["question"]>) {
  const ref = useModal();
  const name = useId();
  const done = (yes: boolean) => {
    show({ question: null });
    answer(yes);
  };
  return (
    <dialog className="alert" ref={ref} role="alertdialog" aria-labelledby={name} onCancel={(e) => { e.preventDefault(); done(false); }}>
      <form onSubmit={(e) => { e.preventDefault(); done(true); }}>
        <h2 id={name}>{title}</h2>
        {text && <p>{text}</p>}
        <div className="row">
          {cancel && <button type="button" className="btn" onClick={() => done(false)}>{cancel}</button>}
          <button className={danger ? "btn go danger" : "btn go"} autoFocus>{ok}</button>
        </div>
      </form>
    </dialog>
  );
}

/** A window with a head, a scrolling middle and a row of buttons. Escape closes it. */
export function Sheet({ title, head, small, className = "", children, foot, onClose, onSubmit }: {
  title: string;
  /** Anything beside the title. */
  head?: ReactNode;
  small?: boolean;
  className?: string;
  children: ReactNode;
  foot: ReactNode;
  onClose: () => void;
  onSubmit?: () => unknown;
}) {
  const ref = useModal();
  const name = useId();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void onSubmit?.();
  };
  return (
    <dialog ref={ref} className={small ? "small" : undefined} aria-labelledby={name} onCancel={(e) => { if (e.target !== ref.current) return; e.preventDefault(); onClose(); }}>
      <form className={`sheet ${className}`} onSubmit={submit}>
        <div className="head"><h2 id={name}>{title}</h2>{head}</div>
        <div className="mid">{children}</div>
        <div className="foot">{foot}</div>
      </form>
    </dialog>
  );
}

/** A sheet that changes something: Remove on the left if it can go, then Cancel and Save. */
export function EditSheet({ save = "Save", onRemove, onSave, ...sheet }: {
  title: string;
  children: ReactNode;
  save?: string;
  onClose: () => void;
  onRemove?: () => unknown;
  /** The sheet stays open when this fails, so nothing typed is lost. */
  onSave: () => unknown;
}) {
  const [busy, setBusy] = useState(false);
  const run = async (work: () => unknown) => {
    setBusy(true);
    if (await attempt(work)) sheet.onClose();
    else setBusy(false);
  };
  return (
    <Sheet small {...sheet} onSubmit={() => run(onSave)} foot={
      <>
        {onRemove && <button type="button" className="btn bad" disabled={busy} onClick={() => run(onRemove)}>Remove</button>}
        <i className="gap" />
        <button type="button" className="btn" onClick={sheet.onClose}>Cancel</button>
        <button className="btn go" disabled={busy}>{save}</button>
      </>
    } />
  );
}

/** A menu that hangs from its button. Closes on Escape or a click elsewhere. */
export function Menu({ button, children }: {
  button: (props: { popoverTarget: string }) => ReactNode;
  children: (close: () => void) => ReactNode;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const from = document.querySelector(`[popovertarget="${CSS.escape(id)}"]`)?.getBoundingClientRect();
    const p = box.current;
    if (!open || !from || !p) return;
    const width = Math.min(318, innerWidth - 20);
    const left = from.left + from.width / 2 < innerWidth / 2 ? from.left : from.right - width;
    p.style.top = `${from.bottom + 8}px`;
    p.style.left = `${Math.max(10, Math.min(innerWidth - width - 10, left))}px`;
    p.style.maxHeight = `${innerHeight - from.bottom - 24}px`;
  }, [open, id]);
  return (
    <>
      {button({ popoverTarget: id })}
      <div className="pop" id={id} ref={box} popover="auto" onBeforeToggle={(e) => setOpen(e.newState === "open")}>
        {open && children(() => box.current?.hidePopover())}
      </div>
    </>
  );
}
