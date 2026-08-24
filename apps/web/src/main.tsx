import { render } from "preact";
import { App } from "./app";

const root = document.getElementById("app");
if (!root) throw new Error("No #app element");
render(<App />, root);
