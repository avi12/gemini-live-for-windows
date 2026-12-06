// A file imported with `?raw` is its text (Vite)
declare module "*?raw" {
  const text: string;
  export default text;
}
