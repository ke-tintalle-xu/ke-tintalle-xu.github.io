// Typesets the formulas on the page with KaTeX, keeps a short formula whole on its line, and keeps
// what follows a formula (a stop, a comma, or the rest of a word such as "-adic") with the formula's end.
document.addEventListener("DOMContentLoaded", function () {
  renderMathInElement(document.body, {
    delimiters: [{ left: "\\(", right: "\\)", display: false }],
    macros: { "\\Q": "\\mathbb{Q}" },
    throwOnError: false,
  });
  var formulas = Array.prototype.slice.call(document.querySelectorAll(".katex"));
  // A formula narrower than ten letters' width never breaks; a longer one may, at a relation.
  // (All widths are measured before anything is changed, so that the page is laid out only once.)
  var short = formulas.map(function (formula) {
    var width = 0;
    formula.querySelectorAll(".katex-html > .katex-base").forEach(function (piece) { width += piece.getBoundingClientRect().width; });
    return width < 10 * parseFloat(getComputedStyle(formula).fontSize);
  });
  formulas.forEach(function (formula, i) {
    if (short[i]) formula.style.whiteSpace = "nowrap";
    var holder = formula.parentNode;
    var next = holder.nextSibling;
    if (holder.tagName !== "SPAN" || !next || next.nodeType !== 3) return;
    var marks = next.textContent.match(/^(?:-\p{L}+)?[.,;:!?)’”]*/u)[0];
    if (!marks) return;
    next.textContent = next.textContent.slice(marks.length);
    var pieces = formula.querySelectorAll(".katex-html > .katex-base");
    if (short[i] || pieces.length < 2) {
      holder.style.whiteSpace = "nowrap";
      holder.appendChild(document.createTextNode(marks));
      return;
    }
    // A long formula may break between its pieces, so only its last piece is tied to the mark.
    var tail = document.createElement("span");
    tail.className = "katex";
    var inner = document.createElement("span");
    inner.className = "katex-html";
    inner.setAttribute("aria-hidden", "true");
    inner.appendChild(pieces[pieces.length - 1]);
    tail.appendChild(inner);
    var tie = document.createElement("span");
    tie.style.whiteSpace = "nowrap";
    tie.appendChild(tail);
    tie.appendChild(document.createTextNode(marks));
    holder.appendChild(tie);
  });
});
