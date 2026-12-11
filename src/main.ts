import "@fontsource-variable/fredoka";
import "@fontsource-variable/nunito";
import "./styles.css";

const root = document.documentElement;
const params = new URLSearchParams(location.search);

if (root.classList.contains("webgl")) {
  // The 3D world is code-split so the list/HTML paints immediately and phones only download three.js when needed.
  import("./app")
    .then(({ start }) => start(params))
    .catch((err) => {
      console.error(err);
      root.classList.remove("webgl");
    });
} else if (params.get("view") === "list") {
  // Offer the way back to the map when WebGL is available.
  const head = document.querySelector(".list__head");
  const c = document.createElement("canvas");
  if (head && (c.getContext("webgl2") || c.getContext("webgl"))) {
    const a = document.createElement("a");
    a.href = "/";
    a.className = "list__back";
    a.textContent = "← Back to the map";
    head.appendChild(a);
  }
}
