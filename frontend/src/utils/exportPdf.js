import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import JSZip from "jszip";

async function captureAllPages() {
  document.body.classList.add("cap");
  await new Promise((r) => setTimeout(r, 100));
  try {
    const pageEls = Array.from(document.querySelectorAll(".page"));
    const canvases = [];
    for (const el of pageEls) {
      const canvas = await html2canvas(el, {
        scale: 2,
        useCORS: true,
        backgroundColor: "#ffffff",
      });
      canvases.push(canvas);
    }
    return canvases;
  } finally {
    document.body.classList.remove("cap");
  }
}

export async function exportPagesToPdf({
  filename = "DHS-Server-Delivery-Report.pdf",
  password = "",
} = {}) {
  const canvases = await captureAllPages();
  const pdfOptions = {
    orientation: "portrait",
    unit: "pt",
    format: "a4",
  };
  if (password) {
    pdfOptions.encryption = {
      userPassword: password,
      ownerPassword: password,
      userPermissions: ["print"],
    };
  }

  const pdf = new jsPDF(pdfOptions);
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();

  canvases.forEach((canvas, i) => {
    const imgData = canvas.toDataURL("image/png");
    if (i > 0) pdf.addPage();
    pdf.addImage(imgData, "PNG", 0, 0, pageW, pageH);
  });

  pdf.save(filename);
}

export async function exportPagesToZip(filename = "DHS-Delivery-Pages.zip") {
  const canvases = await captureAllPages();
  const zip = new JSZip();

  for (let i = 0; i < canvases.length; i++) {
    const dataUrl = canvases[i].toDataURL("image/png");
    const base64 = dataUrl.split(",")[1];
    zip.file(`DHS-Delivery-Page-${i + 1}.png`, base64, { base64: true });
  }

  const blob = await zip.generateAsync({ type: "blob" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function exportPagesToPng(prefix = "DHS-Delivery-Page") {
  const canvases = await captureAllPages();
  canvases.forEach((canvas, i) => {
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `${prefix}-${i + 1}.png`;
    a.click();
  });
}
