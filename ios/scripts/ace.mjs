// Writes Shared/AceDrawing.swift from the web's drawing: node ios/scripts/ace.mjs
import { writeFileSync } from "node:fs";
import { DRAWINGS, SHAPES } from "../../components/ace/drawing.ts";

// Only the drawings with his happy squint.
const pose = (name) => `    static let ${name}: [(commands: String, values: [Double])] = [
${DRAWINGS[name].map((values, i) => `        ("${SHAPES[i]}",\n         [${values.join(", ")}]),`).join("\n")}
    ]`;

writeFileSync(new URL("../Shared/AceDrawing.swift", import.meta.url), `// Generated from components/ace/drawing.ts by scripts/ace.mjs. Do not edit.
enum AceDrawing {
${["glad", "won"].map(pose).join("\n")}
}
`);
