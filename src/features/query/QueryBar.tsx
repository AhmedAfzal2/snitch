import { useEffect, useState, type FormEvent } from "react";
import { useStore } from "../../store/useStore";

const ERROR_VISIBLE_MS = 4000;
const INPUT =
  "min-w-0 rounded border border-line bg-card px-2 py-1 font-mono text-[13px]";

export function QueryBar() {
  const ready = useStore((state) => state.status === "ready");
  const error = useStore((state) => state.queryError);
  const runQuery = useStore((state) => state.runQuery);
  const dismissError = useStore((state) => state.dismissQueryError);
  const [action, setAction] = useState("");
  const [resource, setResource] = useState("");

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(dismissError, ERROR_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [error, dismissError]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void runQuery({ action: action.trim(), resource: resource.trim() || "*" });
  };
  return (
    <form
      onSubmit={submit}
      className="relative flex min-w-0 flex-1 items-center justify-end gap-2 text-sm"
    >
      <label htmlFor="query-action">Who can</label>
      <input
        id="query-action"
        required
        placeholder="s3:GetObject"
        value={action}
        onChange={(e) => setAction(e.target.value)}
        className={`${INPUT} w-44`}
      />
      <label htmlFor="query-resource">on</label>
      <input
        id="query-resource"
        placeholder="* or an ARN"
        value={resource}
        onChange={(e) => setResource(e.target.value)}
        className={`${INPUT} w-72`}
      />
      <button
        type="submit"
        disabled={!ready}
        className="rounded bg-accent px-3 py-1 font-medium text-panel disabled:opacity-40 cursor-pointer hover:text-white disabled:cursor-not-allowed"
      >
        Ask
      </button>
      {error && (
        <p
          role="alert"
          className="absolute top-full right-0 z-20 mt-2 max-w-md rounded border border-critical/40 bg-card px-3 py-2 text-critical shadow"
        >
          {error}
        </p>
      )}
    </form>
  );
}
