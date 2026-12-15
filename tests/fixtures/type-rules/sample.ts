// Mistakes the type-rules check must find (one of each rule), next to the forms it must accept.
type Shape = { t: "circle"; r: number } | { t: "square"; s: number } | { t: "line" };
const work = async () => 1;

export function bad(shape: Shape) {
  work();                                         // floating-promise
  [1, 2].forEach(async () => { await work(); });  // misused-promise
  switch (shape.t) {                              // non-exhaustive: "line" is missing
    case "circle": return shape.r;
    case "square": return shape.s;
  }
  return 0;
}

export async function good(shape: Shape) {
  await work();
  void work();
  work().catch(() => undefined);
  work().then(() => undefined, () => undefined);
  [1, 2].forEach(() => void work());
  switch (shape.t) {
    case "circle": return shape.r;
    case "square": return shape.s;
    case "line": return 0;
  }
}
