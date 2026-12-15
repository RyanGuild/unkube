import { For, createEffect, on } from "solid-js";

export function Console(props: { lines: () => string[] }) {
  let el: HTMLPreElement | undefined;

  createEffect(
    on(
      () => props.lines().length,
      () => {
        if (el) el.scrollTop = el.scrollHeight;
      },
    ),
  );

  return (
    <pre class="console" ref={el}>
      <For each={props.lines()}>
        {(line) => {
          const cls = /ERR|fail|error/i.test(line)
            ? "err"
            : /_OK|Ready|ARMED/i.test(line)
              ? "ok"
              : "dim";
          return (
            <>
              <span class={cls}>{line}</span>
              {"\n"}
            </>
          );
        }}
      </For>
    </pre>
  );
}
