declare module "*.sql" {
  const text: string;
  export default text;
}

declare module "sql.js/dist/sql-wasm-browser.js" {
  export * from "sql.js";
  export { default } from "sql.js";
}
