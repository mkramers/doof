const svgNamespace = "http://www.w3.org/2000/svg";

const icons = {
  folder: [
    '<path d="M5 4h4l3 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-11a2 2 0 0 1 2 -2z" />'
  ],
  folderOpen: [
    '<path d="M5 19h14a2 2 0 0 0 1.84 -1.22l2 -7a2 2 0 0 0 -1.84 -2.78h-15a2 2 0 0 0 -1.84 1.22l-2 7a2 2 0 0 0 1.84 2.78z" />',
    '<path d="M5 8v-2a2 2 0 0 1 2 -2h3l2 2h4a2 2 0 0 1 2 2" />'
  ],
  expandAll: [
    '<path d="M4 5h5" />',
    '<path d="M4 12h5" />',
    '<path d="M4 19h5" />',
    '<path d="M14 6l3 -3l3 3" />',
    '<path d="M17 3v8" />',
    '<path d="M14 18l3 3l3 -3" />',
    '<path d="M17 13v8" />'
  ],
  collapseAll: [
    '<path d="M4 5h5" />',
    '<path d="M4 12h5" />',
    '<path d="M4 19h5" />',
    '<path d="M14 9l3 3l3 -3" />',
    '<path d="M17 4v8" />',
    '<path d="M14 15l3 -3l3 3" />',
    '<path d="M17 12v8" />'
  ],
  autoHide: [
    '<path d="M6 5h12" />',
    '<path d="M8 12h8" />',
    '<path d="M6 19h12" />',
    '<path d="M10 9l2 3l2 -3" />',
    '<path d="M10 15l2 -3l2 3" />'
  ],
  copy: [
    '<path d="M8 8m0 2a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-8a2 2 0 0 1 -2 -2z" />',
    '<path d="M16 8v-2a2 2 0 0 0 -2 -2h-8a2 2 0 0 0 -2 2v8a2 2 0 0 0 2 2h2" />'
  ]
};

export function createIcon(name, className = "ui-icon") {
  const svg = document.createElementNS(svgNamespace, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add(...className.split(" ").filter(Boolean));
  svg.innerHTML = icons[name].join("");
  return svg;
}

export function mountIcon(target, name, className = "ui-icon") {
  target.replaceChildren(createIcon(name, className));
}
