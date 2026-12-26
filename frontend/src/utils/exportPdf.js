import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import JSZip from "jszip";

export const SUPER_PASSWORD = "DHS@1234";
const A4_WIDTH_PT = 595.28;
const A4_WIDTH_EMU = 7559675; // 210 mm
const A4_HEIGHT_EMU = 10692130; // 297 mm

// === Helpers ===
function sanitizeFilename(raw, fallback = "DHS-Delivery-Sheet") {
  const cleaned = String(raw || "")
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || fallback;
}

export function getFirstMobilePassword(report) {
  const firstMobile = String(report?.customer?.contact || "")
    .trim()
    .replace(/[\s-]+/g, "");
  return firstMobile || SUPER_PASSWORD;
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// === PKWARE ZipCrypto (Standard-Compliant Single-File Encrypted ZIP) ===
const CRC_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? (0xedb88320 ^ (c >>> 1)) >>> 0 : c >>> 1;
    }
    tbl[i] = c >>> 0;
  }
  return tbl;
})();

function crc32Update(crc, byte) {
  return (CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)) >>> 0;
}

function crc32Bytes(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = crc32Update(crc, bytes[i]);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeU16(arr, val) {
  arr.push(val & 0xff, (val >>> 8) & 0xff);
}

function writeU32(arr, val) {
  arr.push(val & 0xff, (val >>> 8) & 0xff, (val >>> 16) & 0xff, (val >>> 24) & 0xff);
}

export function createPasswordZipBlob(innerFilename, dataBytes, password) {
  const encoder = new TextEncoder();
  const nameBytes = encoder.encode(innerFilename);
  const pwBytes = encoder.encode(String(password || SUPER_PASSWORD));

  let key0 = 0x12345678;
  let key1 = 0x23456789;
  let key2 = 0x34567890;

  const updateKeys = (b) => {
    key0 = crc32Update(key0, b);
    key1 = (key1 + (key0 & 0xff)) >>> 0;
    key1 = (Math.imul(key1, 134775813) + 1) >>> 0;
    key2 = crc32Update(key2, key1 >>> 24);
  };

  const decryptByte = () => {
    const temp = (key2 | 2) & 0xffff;
    return ((temp * (temp ^ 1)) >>> 8) & 0xff;
  };

  const encryptByte = (b) => {
    const t = decryptByte();
    updateKeys(b);
    return b ^ t;
  };

  for (let i = 0; i < pwBytes.length; i++) {
    updateKeys(pwBytes[i]);
  }

  const crc = crc32Bytes(dataBytes);
  const randHeader = new Uint8Array(12);
  if (window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(randHeader);
  } else {
    for (let i = 0; i < 12; i++) randHeader[i] = Math.floor(Math.random() * 256);
  }
  randHeader[11] = (crc >>> 24) & 0xff;

  const encrypted = new Uint8Array(12 + dataBytes.length);
  for (let i = 0; i < 12; i++) {
    encrypted[i] = encryptByte(randHeader[i]);
  }
  for (let i = 0; i < dataBytes.length; i++) {
    encrypted[12 + i] = encryptByte(dataBytes[i]);
  }

  const now = new Date();
  const dosTime =
    ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xffff;
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) << 9) |
      ((now.getMonth() + 1) << 5) |
      now.getDate()) &
    0xffff;

  const flags = 0x0801; // Bit 0 = ZipCrypto encrypted, Bit 11 = UTF-8 filename
  const compSize = encrypted.length;
  const uncompSize = dataBytes.length;

  const localHdr = [];
  writeU32(localHdr, 0x04034b50);
  writeU16(localHdr, 20);
  writeU16(localHdr, flags);
  writeU16(localHdr, 0); // STORE (method 0)
  writeU16(localHdr, dosTime);
  writeU16(localHdr, dosDate);
  writeU32(localHdr, crc);
  writeU32(localHdr, compSize);
  writeU32(localHdr, uncompSize);
  writeU16(localHdr, nameBytes.length);
  writeU16(localHdr, 0);

  const cdOffset = localHdr.length + nameBytes.length + compSize;

  const cdHdr = [];
  writeU32(cdHdr, 0x02014b50);
  writeU16(cdHdr, 20);
  writeU16(cdHdr, 20);
  writeU16(cdHdr, flags);
  writeU16(cdHdr, 0);
  writeU16(cdHdr, dosTime);
  writeU16(cdHdr, dosDate);
  writeU32(cdHdr, crc);
  writeU32(cdHdr, compSize);
  writeU32(cdHdr, uncompSize);
  writeU16(cdHdr, nameBytes.length);
  writeU16(cdHdr, 0);
  writeU16(cdHdr, 0);
  writeU16(cdHdr, 0);
  writeU16(cdHdr, 0);
  writeU32(cdHdr, 0);
  writeU32(cdHdr, 0);

  const cdSize = cdHdr.length + nameBytes.length;
  const eocd = [];
  writeU32(eocd, 0x06054b50);
  writeU16(eocd, 0);
  writeU16(eocd, 0);
  writeU16(eocd, 1);
  writeU16(eocd, 1);
  writeU32(eocd, cdSize);
  writeU32(eocd, cdOffset);
  writeU16(eocd, 0);

  return new Blob(
    [
      new Uint8Array(localHdr),
      nameBytes,
      encrypted,
      new Uint8Array(cdHdr),
      nameBytes,
      new Uint8Array(eocd),
    ],
    { type: "application/zip" }
  );
}

// === DOM Page Capture (Pixel-Matched Searchable Text Layer & Clickable Links) ===
function collectPageWords(targetDoc, pageEl, pageRect) {
  const words = [];
  const win = targetDoc.defaultView || window;
  const walker = targetDoc.createTreeWalker(pageEl, NodeFilter.SHOW_TEXT);
  let node;

  while ((node = walker.nextNode())) {
    const parent = node.parentElement;
    if (!parent || /^(SCRIPT|STYLE|OPTION|SELECT|TEXTAREA|OPTGROUP)$/i.test(parent.tagName)) {
      continue;
    }
    if (parent.closest(".nocap") || parent.closest(".ctl-input")) continue;
    const cs = win.getComputedStyle(parent);
    if (!cs || cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) {
      continue;
    }

    const fontSizePx = parseFloat(cs.fontSize) || 13;
    const fontWeightNum = parseInt(cs.fontWeight, 10);
    const isBold = cs.fontWeight === "bold" || (Number.isFinite(fontWeightNum) && fontWeightNum >= 600);
    const rawText = node.nodeValue || "";
    const re = /\S+/g;
    let m;

    while ((m = re.exec(rawText))) {
      const token = m[0];
      const startIdx = m.index;
      const endIdx = startIdx + token.length;
      const range = targetDoc.createRange();
      range.setStart(node, startIdx);
      range.setEnd(node, endIdx);
      const rects = Array.from(range.getClientRects()).filter((r) => r.width >= 0.5 && r.height >= 0.5);

      if (rects.length === 1) {
        const r = rects[0];
        words.push({
          text: token,
          x: r.left - pageRect.left,
          y: r.top - pageRect.top,
          width: r.width,
          height: r.height,
          fontSizePx,
          isBold,
        });
      } else if (rects.length > 1) {
        // Long token wrapped across multiple visual lines: split per line so selection hugs each line cleanly
        let segStart = startIdx;
        let segRect = null;
        for (let ci = startIdx; ci < endIdx; ci++) {
          const chRange = targetDoc.createRange();
          chRange.setStart(node, ci);
          chRange.setEnd(node, ci + 1);
          const chRect = chRange.getBoundingClientRect();
          if (chRect.width < 0.2 && chRect.height < 0.2) continue;
          if (!segRect) {
            segRect = { left: chRect.left, right: chRect.right, top: chRect.top, bottom: chRect.bottom };
          } else if (Math.abs(chRect.top - segRect.top) > fontSizePx * 0.6) {
            const frag = rawText.slice(segStart, ci);
            if (frag) {
              words.push({
                text: frag,
                x: segRect.left - pageRect.left,
                y: segRect.top - pageRect.top,
                width: Math.max(0.5, segRect.right - segRect.left),
                height: Math.max(1, segRect.bottom - segRect.top),
                fontSizePx,
                isBold,
              });
            }
            segStart = ci;
            segRect = { left: chRect.left, right: chRect.right, top: chRect.top, bottom: chRect.bottom };
          } else {
            segRect.left = Math.min(segRect.left, chRect.left);
            segRect.right = Math.max(segRect.right, chRect.right);
            segRect.top = Math.min(segRect.top, chRect.top);
            segRect.bottom = Math.max(segRect.bottom, chRect.bottom);
          }
        }
        if (segRect && segStart < endIdx) {
          const frag = rawText.slice(segStart, endIdx);
          if (frag) {
            words.push({
              text: frag,
              x: segRect.left - pageRect.left,
              y: segRect.top - pageRect.top,
              width: Math.max(0.5, segRect.right - segRect.left),
              height: Math.max(1, segRect.bottom - segRect.top),
              fontSizePx,
              isBold,
            });
          }
        }
      } else {
        const r = range.getBoundingClientRect();
        if (r.width >= 0.5 && r.height >= 0.5) {
          words.push({
            text: token,
            x: r.left - pageRect.left,
            y: r.top - pageRect.top,
            width: r.width,
            height: r.height,
            fontSizePx,
            isBold,
          });
        }
      }
    }
  }
  return words;
}

function collectPageLinks(pageEl, pageRect) {
  return Array.from(pageEl.querySelectorAll("[data-link]")).map((el) => {
    const r = el.getBoundingClientRect();
    return {
      x: r.left - pageRect.left,
      y: r.top - pageRect.top,
      width: r.width,
      height: r.height,
      url: el.getAttribute("data-link"),
    };
  });
}

function replaceInputsForCapture(clonedDoc, clonedPage) {
  // Reinforce inline img rule in cloned document so html2canvas text metrics never shift downward
  const fixStyle = clonedDoc.createElement("style");
  fixStyle.textContent = "body > div > img { display: inline !important; }";
  clonedDoc.head?.appendChild(fixStyle);

  clonedPage.style.width = "800px";
  clonedPage.style.minWidth = "800px";
  clonedPage.style.maxWidth = "800px";
  clonedPage.style.minHeight = "1131px";
  clonedPage.style.margin = "0";
  clonedPage.style.boxShadow = "none";

  const fields = clonedPage.querySelectorAll("input, textarea");
  fields.forEach((field) => {
    const cs = clonedDoc.defaultView?.getComputedStyle(field);
    if (!cs || cs.display === "none" || cs.visibility === "hidden") return;
    if (field.classList.contains("ctl-input") || field.classList.contains("nocap")) return;
    const type = (field.getAttribute("type") || "text").toLowerCase();
    if (type === "checkbox" || type === "radio" || type === "file" || type === "hidden") return;

    const isTextarea = field.tagName === "TEXTAREA";
    const div = clonedDoc.createElement("div");
    div.textContent = field.value || "";
    const isFlexItem = field.classList.contains("flex-1");
    if (isFlexItem) {
      div.style.flex = "1 1 0%";
      div.style.width = "auto";
      div.style.minWidth = "0";
    } else {
      div.style.width = "100%";
    }
    div.style.minHeight = isTextarea ? "20px" : "0";
    div.style.padding = isTextarea ? "2px 0px" : "0px";
    div.style.margin = "0";
    div.style.fontFamily = cs.fontFamily;
    div.style.fontSize = cs.fontSize || "13.5px";
    div.style.fontWeight = cs.fontWeight || "500";
    div.style.letterSpacing = cs.letterSpacing || "normal";
    div.style.textAlign = cs.textAlign || "left";
    div.style.lineHeight = isTextarea ? "1.45" : "1.4";
    div.style.color = cs.color || "#141414";
    div.style.whiteSpace = "pre-wrap";
    div.style.wordBreak = "break-word";
    div.style.overflow = "visible";
    div.style.boxSizing = "border-box";
    div.style.display = "block";
    field.parentNode?.replaceChild(div, field);
  });
}

async function capturePageElement(pageEl, overridePn = null, overridePt = null) {
  const pnEl = pageEl.querySelector(".pn");
  const ptEl = pageEl.querySelector(".pt");
  const origPn = pnEl ? pnEl.textContent : null;
  const origPt = ptEl ? ptEl.textContent : null;

  if (overridePn !== null && pnEl) pnEl.textContent = String(overridePn);
  if (overridePt !== null && ptEl) ptEl.textContent = String(overridePt);

  try {
    if (document.fonts?.ready) {
      await document.fonts.ready;
    }
    let measuredWords = [];
    let measuredLinks = [];
    let measuredWidth = 800;

    const canvas = await html2canvas(pageEl, {
      scale: 2,
      useCORS: true,
      backgroundColor: "#ffffff",
      width: 800,
      windowWidth: 1280,
      scrollX: 0,
      scrollY: 0,
      onclone: (clonedDoc, clonedEl) => {
        replaceInputsForCapture(clonedDoc, clonedEl);
        // Force reflow so every replaced input/textarea div has its exact painted coordinates
        void clonedEl.offsetHeight;
        const clonedRect = clonedEl.getBoundingClientRect();
        if (clonedRect.width > 0 && clonedRect.height > 0) {
          measuredWidth = clonedRect.width;
          measuredWords = collectPageWords(clonedDoc, clonedEl, clonedRect);
          measuredLinks = collectPageLinks(clonedEl, clonedRect);
        }
      },
    });

    // Defensive fallback if cloned document returned no layout rects
    if (measuredWords.length === 0) {
      const liveRect = pageEl.getBoundingClientRect();
      measuredWidth = liveRect.width || 800;
      measuredWords = collectPageWords(document, pageEl, liveRect);
      measuredLinks = collectPageLinks(pageEl, liveRect);
    }

    return {
      pageWidth: measuredWidth,
      words: measuredWords,
      links: measuredLinks,
      canvas,
    };
  } finally {
    if (overridePn !== null && pnEl && origPn !== null) pnEl.textContent = origPn;
    if (overridePt !== null && ptEl && origPt !== null) ptEl.textContent = origPt;
  }
}

async function capturePagesForMode(splitPerVm, container = null) {
  if (document.activeElement && typeof document.activeElement.blur === "function") {
    document.activeElement.blur();
  }
  document.body.classList.add("cap");
  await new Promise((r) => setTimeout(r, 140));

  try {
    const rootEl = container || document;
    const allPages = Array.from(rootEl.querySelectorAll(".page"));
    if (allPages.length === 0) {
      throw new Error("No delivery sheet pages found to export.");
    }
    const vmPages = allPages.filter((el) => el.getAttribute("data-page-role") === "vm");

    if (!splitPerVm || vmPages.length <= 1) {
      const captured = [];
      for (const el of allPages) {
        captured.push(await capturePageElement(el));
      }
      return { mode: "combined", sets: [{ pages: captured, vmIndex: 0 }] };
    }

    const firstVmIdx = allPages.indexOf(vmPages[0]);
    const leadingPages = allPages.slice(0, firstVmIdx);
    const trailingPages = allPages
      .slice(firstVmIdx)
      .filter((el) => el.getAttribute("data-page-role") !== "vm");
    const totalPerVm = leadingPages.length + 1 + trailingPages.length;

    const capLeading = [];
    for (let i = 0; i < leadingPages.length; i++) {
      capLeading.push(await capturePageElement(leadingPages[i], i + 1, totalPerVm));
    }

    const capTrailing = [];
    for (let i = 0; i < trailingPages.length; i++) {
      capTrailing.push(
        await capturePageElement(trailingPages[i], leadingPages.length + 2 + i, totalPerVm)
      );
    }

    const sets = [];
    for (let i = 0; i < vmPages.length; i++) {
      const capVm = await capturePageElement(vmPages[i], leadingPages.length + 1, totalPerVm);
      sets.push({
        vmIndex: i,
        vmIp: vmPages[i].getAttribute("data-vm-ip") || "",
        pages: [...capLeading, capVm, ...capTrailing],
      });
    }
    return { mode: "separate", sets };
  } finally {
    document.body.classList.remove("cap");
  }
}

// === PDF Builder (Dual Password: First Mobile No + Super Password DHS@1234) ===
function drawInvisibleTextLayer(pdf, words, scale) {
  const canWriteTz = typeof pdf.internal?.write === "function";
  let lastBold = null;

  words.forEach((w) => {
    const clean = String(w.text || "")
      .replace(/[\u2013\u2014]/g, "-")
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/\u2026/g, "...")
      .replace(/[^\x20-\xFF]/g, "");
    if (!clean) return;

    const wantBold = Boolean(w.isBold);
    if (lastBold !== wantBold) {
      pdf.setFont("helvetica", wantBold ? "bold" : "normal");
      lastBold = wantBold;
    }

    const fontSizePx = w.fontSizePx || Math.max(6, w.height * 0.78);
    const fontSizePt = Math.max(4, fontSizePx * scale);
    pdf.setFontSize(fontSizePt);

    const targetW = w.width * scale;
    const naturalW = pdf.getTextWidth(clean);
    const baselineY = (w.y + w.height * 0.5 + fontSizePx * 0.34) * scale;

    if (canWriteTz && naturalW > 0.01 && targetW > 0.01) {
      // Exact PDF horizontal scaling (Tz) locks selection highlight to the exact rendered glyph bounds
      const tz = Math.max(40, Math.min(250, (targetW / naturalW) * 100));
      pdf.internal.write(`${tz.toFixed(2)} Tz`);
      pdf.text(clean, w.x * scale, baselineY, {
        renderingMode: "invisible",
      });
    } else {
      let charSpace =
        clean.length > 1 ? (targetW - naturalW) / (clean.length - 1) : 0;
      charSpace = Math.max(-1.5, Math.min(3.5, charSpace));
      pdf.text(clean, w.x * scale, baselineY, {
        renderingMode: "invisible",
        charSpace,
      });
    }
  });

  if (canWriteTz) {
    pdf.internal.write("100 Tz");
  }
}

function buildPdfBlob(capturedPages, { passwordProtected = false, userPassword = "" } = {}) {
  let pdf = null;
  capturedPages.forEach((p, idx) => {
    const pageH = (A4_WIDTH_PT * p.canvas.height) / p.canvas.width;
    if (idx === 0) {
      const opts = {
        orientation: "portrait",
        unit: "pt",
        format: [A4_WIDTH_PT, pageH],
        compress: true,
      };
      if (passwordProtected) {
        opts.encryption = {
          userPassword: String(userPassword || SUPER_PASSWORD),
          ownerPassword: SUPER_PASSWORD,
          userPermissions: ["print", "copy"],
        };
      }
      pdf = new jsPDF(opts);
    } else {
      pdf.addPage([A4_WIDTH_PT, pageH], "portrait");
    }

    pdf.addImage(p.canvas.toDataURL("image/jpeg", 0.95), "JPEG", 0, 0, A4_WIDTH_PT, pageH);
    const scale = p.pageWidth > 0 ? A4_WIDTH_PT / p.pageWidth : 1;
    drawInvisibleTextLayer(pdf, p.words, scale);
    p.links.forEach((lnk) => {
      if (lnk.url) {
        pdf.link(lnk.x * scale, lnk.y * scale, lnk.width * scale, lnk.height * scale, {
          url: lnk.url,
        });
      }
    });
  });
  return pdf.output("blob");
}

// === Word (.docx) Builder (Pure OOXML via JSZip, 100% Pixel-Matched A4 Pages) ===
function dataUrlToUint8Array(dataUrl) {
  const base64 = dataUrl.split(",")[1] || "";
  const bin = atob(base64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
}

async function buildDocxBytes(capturedPages) {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="jpeg" ContentType="image/jpeg"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  );

  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );

  const relsLines = [];
  const paraBlocks = [];

  capturedPages.forEach((p, idx) => {
    const rid = `rId${idx + 1}`;
    const target = `media/page${idx + 1}.jpeg`;
    const jpegBytes = dataUrlToUint8Array(p.canvas.toDataURL("image/jpeg", 0.94));
    zip.file(`word/${target}`, jpegBytes);
    relsLines.push(
      `  <Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${target}"/>`
    );

    let cx = A4_WIDTH_EMU;
    let cy = Math.round(cx * (p.canvas.height / p.canvas.width));
    if (cy > A4_HEIGHT_EMU) {
      cy = A4_HEIGHT_EMU;
      cx = Math.round(cy * (p.canvas.width / p.canvas.height));
    }

    const pageBreak = idx > 0 ? '<w:r><w:br w:type="page"/></w:r>' : "";
    paraBlocks.push(`    <w:p>
      <w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr>
      ${pageBreak}
      <w:r>
        <w:drawing>
          <wp:inline distT="0" distB="0" distL="0" distR="0"
            xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">
            <wp:extent cx="${cx}" cy="${cy}"/>
            <wp:docPr id="${idx + 1}" name="Page ${idx + 1}"/>
            <a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
              <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
                <pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
                  <pic:nvPicPr>
                    <pic:cNvPr id="${idx + 1}" name="page${idx + 1}.jpeg"/>
                    <pic:cNvPicPr/>
                  </pic:nvPicPr>
                  <pic:blipFill>
                    <a:blip r:embed="${rid}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/>
                    <a:stretch><a:fillRect/></a:stretch>
                  </pic:blipFill>
                  <pic:spPr>
                    <a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>
                    <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
                  </pic:spPr>
                </pic:pic>
              </a:graphicData>
            </a:graphic>
          </wp:inline>
        </w:drawing>
      </w:r>
    </w:p>`);
  });

  zip.file(
    "word/_rels/document.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${relsLines.join("\n")}
</Relationships>`
  );

  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
            xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
${paraBlocks.join("\n")}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="0" w:right="0" w:bottom="0" w:left="0" w:header="0" w:footer="0" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`
  );

  return zip.generateAsync({ type: "uint8array" });
}

// === Stitched PNG Builder (Exact v53 Style) ===
async function stitchPagesToPngBlob(capturedPages) {
  const width = capturedPages[0].canvas.width;
  const totalHeight = capturedPages.reduce((sum, p) => sum + p.canvas.height, 0);
  const out = document.createElement("canvas");
  out.width = width;
  out.height = totalHeight;
  const ctx = out.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, totalHeight);
  let y = 0;
  for (const p of capturedPages) {
    ctx.drawImage(p.canvas, 0, y);
    y += p.canvas.height;
  }
  return new Promise((resolve, reject) => {
    out.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Could not encode PNG image."));
    }, "image/png");
  });
}

// === Unified Export Entry Point ===
// format: "pdf" | "word" | "image"
// splitPerVm: true -> separate file per VM (if vms > 1); false -> all VMs in one single file
// passwordProtected: true -> PDF uses (1st mobile no + super DHS@1234); Word/Image uses encrypted ZIP with 1st mobile no
export async function exportReport({
  report,
  format = "pdf",
  passwordProtected = true,
  splitPerVm = false,
  container = null,
}) {
  const vms = report?.vms || [];
  const vmCount = vms.length;
  const effectiveSplit = Boolean(splitPerVm && vmCount > 1);
  const userPassword = getFirstMobilePassword(report);

  const custBase = sanitizeFilename(report?.customer?.name, "DHS-Delivery-Sheet");
  const singleVmIp = sanitizeFilename(vms[0]?.publicIp, custBase);
  const combinedBase = vmCount > 1 ? `${custBase}_${vmCount}-VMs` : singleVmIp;

  const { sets } = await capturePagesForMode(effectiveSplit, container);
  const downloadedNames = [];

  for (let i = 0; i < sets.length; i++) {
    const set = sets[i];
    const vmIp = vms[set.vmIndex]?.publicIp || set.vmIp || "";
    const baseName = effectiveSplit
      ? sanitizeFilename(vmIp, `${custBase}_VM-${set.vmIndex + 1}`)
      : combinedBase;

    if (i > 0) {
      await new Promise((r) => setTimeout(r, 450));
    }

    if (format === "pdf") {
      const pdfBlob = buildPdfBlob(set.pages, {
        passwordProtected,
        userPassword,
      });
      const outName = `${baseName}.pdf`;
      triggerBlobDownload(pdfBlob, outName);
      downloadedNames.push(outName);
    } else if (format === "word") {
      const docxBytes = await buildDocxBytes(set.pages);
      const docxName = `${baseName}.docx`;
      if (passwordProtected) {
        const zipBlob = createPasswordZipBlob(docxName, docxBytes, userPassword);
        const zipName = `${baseName}_Word.zip`;
        triggerBlobDownload(zipBlob, zipName);
        downloadedNames.push(zipName);
      } else {
        const docxBlob = new Blob([docxBytes], {
          type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        });
        triggerBlobDownload(docxBlob, docxName);
        downloadedNames.push(docxName);
      }
    } else if (format === "image") {
      const pngBlob = await stitchPagesToPngBlob(set.pages);
      const pngName = `${baseName}.png`;
      if (passwordProtected) {
        const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
        const zipBlob = createPasswordZipBlob(pngName, pngBytes, userPassword);
        const zipName = `${baseName}_Image.zip`;
        triggerBlobDownload(zipBlob, zipName);
        downloadedNames.push(zipName);
      } else {
        triggerBlobDownload(pngBlob, pngName);
        downloadedNames.push(pngName);
      }
    }
  }

  return {
    files: downloadedNames,
    passwordProtected,
    userPassword,
    superPassword: SUPER_PASSWORD,
    splitPerVm: effectiveSplit,
  };
}
