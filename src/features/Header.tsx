import type { ChangeEvent } from "react";
import { SAMPLES } from "../samples";
import { loadInput } from "../store/useStore";
import { QueryBar } from "./query/QueryBar";

const CONTROL =
  "cursor-pointer rounded border border-line bg-card px-2.5 py-1 text-sm hover:bg-hover";

export function Header() {
  const openSample = async (event: ChangeEvent<HTMLSelectElement>) => {
    const sample = SAMPLES.find((item) => item.id === event.target.value);
    if (sample) loadInput(await sample.load());
  };
  const openFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (file) loadInput(await file.text());
    input.value = ""; // lets the same file be chosen again
  };
  return (
    <header className="flex shrink-0 items-center gap-3 border-b border-line bg-card px-4 py-3">
      <h1 className="text-xl font-bold text-accent">Snitch</h1>
      <select
        aria-label="Load a sample"
        value=""
        onChange={openSample}
        className={CONTROL}
      >
        <option value="" disabled>
          Load a sample
        </option>
        {SAMPLES.map(({ id, title }) => (
          <option key={id} value={id}>
            {title}
          </option>
        ))}
      </select>
      <label
        className={`${CONTROL} whitespace-nowrap focus-within:outline-2 focus-within:outline-accent`}
      >
        Open file
        <input
          type="file"
          accept=".json,application/json"
          onChange={openFile}
          className="sr-only"
        />
      </label>
      <QueryBar />
    </header>
  );
}
