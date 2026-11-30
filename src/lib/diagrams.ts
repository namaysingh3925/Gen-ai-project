/** Draws Mermaid diagrams as images for PDF and Word reports. Browser only: Mermaid needs a page to measure text in. */

const MAX_SIDE = 2400;
const MAX_JPEG = 1_400_000; // base64 characters, all diagrams together stay well under the 4 MB request limit

export interface DiagramImage {
  source: string;
  jpeg: string;
}

const sources = (markdown: string) => [...markdown.matchAll(/^[ \t]*```mermaid[^\n]*\n([\s\S]*?)^[ \t]*```/gm)].map((m) => m[1].replace(/\r\n/g, "\n").trim());

/** Without HTML labels Mermaid places text by its first baseline, which leaves it low in the box. */
function centreLabels(svg: SVGSVGElement) {
  svg.style.cssText += ";position:absolute;left:-99999px;top:0"; // text can only be measured inside the page
  document.body.append(svg);
  for (const node of svg.querySelectorAll<SVGGElement>("g.node")) {
    const label = node.querySelector<SVGGElement>("g.label");
    const shape = node.querySelector<SVGGraphicsElement>(":scope > .label-container, :scope > rect, :scope > path, :scope > polygon, :scope > circle");
    if (!label || !shape) continue;
    const text = label.getBoundingClientRect();
    const box = shape.getBoundingClientRect();
    if (!text.height || !box.height) continue;
    const off = (box.top + box.height / 2 - (text.top + text.height / 2)) / (svg.getBoundingClientRect().width / svg.viewBox.baseVal.width);
    label.setAttribute("transform", `${label.getAttribute("transform") ?? ""} translate(0, ${off})`);
  }
  svg.remove();
  svg.style.position = svg.style.left = svg.style.top = "";
}

async function toJpeg(svg: string): Promise<string> {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement as unknown as SVGSVGElement;
  const [, , width, height] = (doc.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
  if (!(width > 0) || !(height > 0)) throw new Error("diagram has no size");
  const scale = Math.min(2, MAX_SIDE / Math.max(width, height));
  doc.setAttribute("width", String(width * scale));
  doc.setAttribute("height", String(height * scale));

  centreLabels(doc);

  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(doc))}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.92).split(",")[1];
}

/** Diagrams that cannot be drawn are left out: the report then shows their source instead. */
export async function drawDiagrams(markdowns: string[]): Promise<DiagramImage[]> {
  const wanted = [...new Set(markdowns.flatMap(sources))].slice(0, 8);
  if (!wanted.length) return [];
  const mermaid = (await import("mermaid")).default;
  // Page diagrams set their own (dark) theme every time they draw, so this does not leak into them.
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: "base",
    htmlLabels: false, // HTML inside an SVG cannot be painted onto a canvas
    flowchart: { htmlLabels: false, useMaxWidth: false, wrappingWidth: 320, padding: 22 },
    themeCSS: ".edgeLabel rect, .edgeLabel .background { opacity: 1 !important; fill: #fff !important; }",
    themeVariables: {
      fontFamily: "Arial, Helvetica, sans-serif",
      fontSize: "15px",
      background: "#ffffff",
      primaryColor: "#fff6cc",
      primaryTextColor: "#1a1a1e",
      primaryBorderColor: "#1a1a1e",
      lineColor: "#55555c",
      textColor: "#1a1a1e",
      edgeLabelBackground: "#ffffff",
      useGradient: false,
      dropShadow: "none",
    },
  });
  const out: DiagramImage[] = [];
  for (const [n, source] of wanted.entries()) {
    const id = `report-diagram-${n}`;
    try {
      if (!(await mermaid.parse(source, { suppressErrors: true }))) continue;
      const jpeg = await toJpeg((await mermaid.render(id, source)).svg);
      if (out.reduce((t, d) => t + d.jpeg.length, jpeg.length) <= MAX_JPEG * 2 && jpeg.length <= MAX_JPEG) out.push({ source, jpeg });
    } catch {
      document.getElementById(`d${id}`)?.remove();
    }
  }
  return out;
}
