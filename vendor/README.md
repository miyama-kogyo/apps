# First article import and QR scanning

- pdfjs-dist 5.4.624, Apache 2.0, npm build/pdf.min.mjs and build/pdf.worker.min.mjs. Both are served as JavaScript modules with a .js extension. See pdfjs-LICENSE.txt.
- jsqr 1.4.0, Apache 2.0, npm dist/jsQR.js. See jsQR-LICENSE.txt.
- fflate 0.8.2, MIT, npm esm/browser.js. See fflate-LICENSE.txt. Used for local XLSX decompression.
- The PDF, master workbook and QR image are parsed in the browser.

# Label PDF export dependencies

Loaded on demand by `change-label-export.js`. Label data is rendered in the
browser and is not sent to an external conversion service.

- html2canvas 1.4.1 (MIT): https://github.com/niklasvh/html2canvas
  - Distribution: https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js
  - License: `html2canvas-LICENSE.txt`
- pdf-lib 1.17.1 (MIT): https://github.com/Hopding/pdf-lib
  - Distribution: https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js
  - License: `pdf-lib-LICENSE.md`
