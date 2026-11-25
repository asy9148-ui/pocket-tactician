import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const modules = ["player-profiles", "squads", "team-workspace", "custom-player", "tactics-note", "simulation", "report", "ui", "builder", "views", "custom-form", "match-pitch", "matchcast", "admin", "roster-import", "app"];
const read = (filename) => readFile(new URL(filename, import.meta.url), "utf8");
const dataUri = async (filename, type) => `data:${type};base64,${(await readFile(new URL(filename, import.meta.url))).toString("base64")}`;
const [template, styles, reportStyles, customStyles, matchStyles, adminStyles, stadium, icon, ...sources] = await Promise.all([
  read("index.html"), read("styles.css"), read("report.css"), read("custom-form.css"),
  read("matchcast.css"), read("admin.css"),
  dataUri("assets/stadium.jpg", "image/jpeg"), dataUri("assets/icon-192.png", "image/png"),
  ...modules.map((name) => read(`${name}.mjs`)),
]);

// The project only uses named imports and declarations in its browser modules.
// Keep each module in its own scope when preparing the file:// version.
const registry = modules.map((moduleName, index) => {
  const names = [];
  const body = sources[index]
    .replace(/^import \{([^}]+)\} from "\.\/([\w-]+)\.mjs";\r?$/gm, (_, imports, dependency) => {
      if (!modules.slice(0, index).includes(dependency)) throw new Error(`Unexpected dependency: ${dependency}`);
      const bindings = imports.trim().replace(/\s+as\s+/g, ": ");
      return `const { ${bindings} } = loaded[${JSON.stringify(dependency)}];`;
    })
    .replace(/^export (const|function) (\w+)/gm, (_, kind, name) => {
      names.push(name);
      return `${kind} ${name}`;
    });
  if (/^(?:import|export)\s/m.test(body)) throw new Error(`Unsupported module syntax in ${moduleName}`);
  return `loaded[${JSON.stringify(moduleName)}] = (() => {\n${body}\nreturn { ${names.join(", ")} };\n})();`;
}).join("\n");

const css = `${styles}\n${reportStyles}\n${customStyles}\n${matchStyles}\n${adminStyles}`.replaceAll("assets/stadium.jpg", stadium);
const script = `(() => {\n"use strict";\nconst loaded = {};\n${registry}\n})();`.replace(/<\/script/gi, "<\\/script");
const html = template
  .replace(/^[ \t]*<link rel="(?:manifest|apple-touch-icon|stylesheet)"[^>]*>\r?\n/gm, "")
  .replace('href="assets/icon-192.png"', `href="${icon}"`)
  .replace("</head>", () => `<style>\n${css}\n</style>\n</head>`)
  .replace('<script type="module" src="app.mjs"></script>', () => `<script>\n${script}\n</script>`);

const output = resolve(process.argv[2] || "Pocket Tactician.html");
await writeFile(output, html, "utf8");
console.log(output);
