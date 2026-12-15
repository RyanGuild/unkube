export function chipClass(state: string) {
  if (state === "Ready" || state === "Running" || state === "ok") return "chip ok";
  if (
    state === "Booting" ||
    state === "Stopping" ||
    state === "Joining" ||
    state === "Pending"
  )
    return "chip warn";
  if (state === "Absent" || state === "idle") return "chip";
  return "chip err";
}

export function StatusChip(props: { label: string; state?: string }) {
  return (
    <span class={chipClass(props.state || props.label)}>{props.label}</span>
  );
}
