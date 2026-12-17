import { renderAsync } from 'docx-preview';
import html2canvas from 'html2canvas-pro';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';

interface ExtractedWatermarkText {
  kind: 'text';
  text: string;
  fontFamily: string;
  color: string;
  opacity: number;
  rotationDeg: number;
  fontSizePx: number;
}

interface ExtractedWatermarkImage {
  kind: 'image';
  dataUrl: string;
  opacity: number;
  rotationDeg: number;
  widthPx: number;
  heightPx: number;
}

interface ExtractedFloatingShape {
  kind: 'shape';
  shapeType: string;
  xPx: number;
  yPx: number;
  widthPx: number;
  heightPx: number;
  fillColor: string;
  strokeColor: string;
  strokeWidthPx: number;
  rotationDeg: number;
  text: string;
  textColor: string;
  behindDoc: boolean;
}

type ExtractedOverlay =
  | ExtractedWatermarkText
  | ExtractedWatermarkImage
  | ExtractedFloatingShape;

function parseCssStyleMap(styleText: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const part of styleText.split(';')) {
    const idx = part.indexOf(':');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim().toLowerCase();
    const v = part.slice(idx + 1).trim();
    if (k && v) map[k] = v;
  }
  return map;
}

function parseLengthToPx(val: string | undefined, fallbackPx: number): number {
  if (!val) return fallbackPx;
  const trimmed = val.trim().toLowerCase();
  const num = parseFloat(trimmed);
  if (Number.isNaN(num)) return fallbackPx;
  if (trimmed.endsWith('pt')) return (num * 96) / 72;
  if (trimmed.endsWith('in')) return num * 96;
  if (trimmed.endsWith('cm')) return (num * 96) / 2.54;
  if (trimmed.endsWith('mm')) return (num * 96) / 25.4;
  return num;
}

function emuToPx(emuStr: string | null | undefined, fallbackPx = 0): number {
  if (!emuStr) return fallbackPx;
  const n = Number(emuStr);
  if (Number.isNaN(n)) return fallbackPx;
  return (n / 914400) * 96;
}

function normalizeVmlColor(raw: string | null | undefined, fallback: string): string {
  if (!raw) return fallback;
  const clean = raw.trim().split(/\s+/)[0];
  if (!clean) return fallback;
  if (/^[0-9a-fA-F]{6}$/.test(clean)) return `#${clean}`;
  return clean;
}

function parseVmlRotationDeg(raw: string | undefined): number {
  if (!raw) return 0;
  const num = parseFloat(raw);
  if (Number.isNaN(num)) return 0;
  return num > 180 ? num - 360 : num;
}

function parseOpacity(raw: string | null | undefined, fallback: number): number {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (trimmed.endsWith('f')) {
    const val = parseFloat(trimmed.slice(0, -1));
    if (!Number.isNaN(val)) return Math.max(0.05, Math.min(1, val / 65536));
  }
  const num = parseFloat(trimmed);
  if (Number.isNaN(num)) return fallback;
  if (num > 1 && num <= 100) return num / 100;
  return Math.max(0.05, Math.min(1, num));
}

function guessMimeFromPath(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'image/png';
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function resolveZipTarget(baseFolder: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = `${baseFolder}/${target}`.split('/');
  const resolved: string[] = [];
  for (const p of parts) {
    if (!p || p === '.') continue;
    if (p === '..') resolved.pop();
    else resolved.push(p);
  }
  return resolved.join('/');
}

async function loadRelsMap(
  zip: JSZip,
  relsPath: string,
  baseFolder: string,
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const file = zip.file(relsPath);
  if (!file) return map;
  const xmlText = await file.async('string');
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const rels = Array.from(doc.getElementsByTagName('*')).filter(
    (el) => el.localName === 'Relationship',
  );
  for (const rel of rels) {
    const id = rel.getAttribute('Id');
    const target = rel.getAttribute('Target');
    if (id && target) {
      map.set(id, resolveZipTarget(baseFolder, target));
    }
  }
  return map;
}

async function extractOverlaysFromDocx(docxBuffer: ArrayBuffer): Promise<{
  headerWatermarks: ExtractedOverlay[];
  documentShapes: ExtractedFloatingShape[];
}> {
  const zip = await JSZip.loadAsync(docxBuffer);
  const headerWatermarks: ExtractedOverlay[] = [];
  const documentShapes: ExtractedFloatingShape[] = [];
  const seenWatermarkKeys = new Set<string>();

  const parser = new DOMParser();

  // 1. Inspect header XML files for VML watermarks (text & image)
  const headerPaths = Object.keys(zip.files).filter((p) =>
    /^word\/header\d*\.xml$/i.test(p),
  );

  for (const hdrPath of headerPaths) {
    const hdrFile = zip.file(hdrPath);
    if (!hdrFile) continue;
    const fileName = hdrPath.split('/').pop() || '';
    const relsMap = await loadRelsMap(zip, `word/_rels/${fileName}.rels`, 'word');
    const xmlStr = await hdrFile.async('string');
    const doc = parser.parseFromString(xmlStr, 'application/xml');

    const shapes = Array.from(doc.getElementsByTagName('*')).filter(
      (el) => el.localName === 'shape' || el.localName === 'rect' || el.localName === 'oval',
    );

    for (const shape of shapes) {
      const styleMap = parseCssStyleMap(shape.getAttribute('style') || '');
      const rotationDeg = parseVmlRotationDeg(styleMap['rotation']);
      const fillEl = Array.from(shape.children).find((c) => c.localName === 'fill');
      const opacity = parseOpacity(fillEl?.getAttribute('opacity'), 0.35);

      const textPathEl = Array.from(shape.children).find((c) => c.localName === 'textpath');
      if (textPathEl) {
        const wmText = (textPathEl.getAttribute('string') || '').trim();
        if (wmText) {
          const tpStyle = parseCssStyleMap(textPathEl.getAttribute('style') || '');
          const fontFamily = (tpStyle['font-family'] || 'Calibri, Arial, sans-serif').replace(
            /['"]/g,
            '',
          );
          const color = normalizeVmlColor(shape.getAttribute('fillcolor'), '#94A3B8');
          const heightPx = parseLengthToPx(styleMap['height'], 110);
          const fontSizePx = Math.max(42, Math.min(130, heightPx * 0.72));
          const dedupeKey = `txt:${wmText}:${rotationDeg}:${color}`;
          if (!seenWatermarkKeys.has(dedupeKey)) {
            seenWatermarkKeys.add(dedupeKey);
            headerWatermarks.push({
              kind: 'text',
              text: wmText,
              fontFamily,
              color,
              opacity,
              rotationDeg,
              fontSizePx,
            });
          }
        }
        continue;
      }

      const imageDataEl = Array.from(shape.children).find((c) => c.localName === 'imagedata');
      if (imageDataEl) {
        const rId =
          imageDataEl.getAttribute('r:id') ||
          imageDataEl.getAttributeNS(
            'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
            'id',
          );
        const mediaPath = rId ? relsMap.get(rId) : undefined;
        if (mediaPath) {
          const mediaFile = zip.file(mediaPath);
          if (mediaFile) {
            const bytes = await mediaFile.async('uint8array');
            const mime = guessMimeFromPath(mediaPath);
            const dataUrl = `data:${mime};base64,${uint8ToBase64(bytes)}`;
            const shapeId = (shape.getAttribute('id') || '').toLowerCase();
            const isWatermark =
              shapeId.includes('watermark') ||
              shapeId.includes('picture') ||
              styleMap['position'] === 'absolute';
            if (isWatermark) {
              const dedupeKey = `img:${mediaPath}`;
              if (!seenWatermarkKeys.has(dedupeKey)) {
                seenWatermarkKeys.add(dedupeKey);
                headerWatermarks.push({
                  kind: 'image',
                  dataUrl,
                  opacity,
                  rotationDeg,
                  widthPx: parseLengthToPx(styleMap['width'], 420),
                  heightPx: parseLengthToPx(styleMap['height'], 420),
                });
              }
            }
          }
        }
      }
    }
  }

  // 2. Inspect word/document.xml for DrawingML shapes (wps:wsp) inside wp:anchor
  const docFile = zip.file('word/document.xml');
  if (docFile) {
    const docXml = parser.parseFromString(await docFile.async('string'), 'application/xml');
    const anchors = Array.from(docXml.getElementsByTagName('*')).filter(
      (el) => el.localName === 'anchor',
    );
    for (const anchor of anchors) {
      const wsp = Array.from(anchor.getElementsByTagName('*')).find(
        (el) => el.localName === 'wsp',
      );
      if (!wsp) continue;

      const behindDoc = anchor.getAttribute('behindDoc') === '1';
      const extent = Array.from(anchor.children).find((c) => c.localName === 'extent');
      const posH = Array.from(anchor.children).find((c) => c.localName === 'positionH');
      const posV = Array.from(anchor.children).find((c) => c.localName === 'positionV');
      const posOffsetH = posH
        ? Array.from(posH.children).find((c) => c.localName === 'posOffset')?.textContent
        : '0';
      const posOffsetV = posV
        ? Array.from(posV.children).find((c) => c.localName === 'posOffset')?.textContent
        : '0';

      const widthPx = emuToPx(extent?.getAttribute('cx'), 180);
      const heightPx = emuToPx(extent?.getAttribute('cy'), 80);
      const xPx = emuToPx(posOffsetH, 60);
      const yPx = emuToPx(posOffsetV, 60);

      const spPr = Array.from(wsp.children).find((c) => c.localName === 'spPr');
      const xfrm = spPr ? Array.from(spPr.children).find((c) => c.localName === 'xfrm') : null;
      const rotRaw = xfrm?.getAttribute('rot');
      const rotationDeg = rotRaw ? Number(rotRaw) / 60000 : 0;

      const prstGeom = spPr
        ? Array.from(spPr.children).find((c) => c.localName === 'prstGeom')
        : null;
      const shapeType = prstGeom?.getAttribute('prst') || 'rect';

      const solidFill = spPr
        ? Array.from(spPr.children).find((c) => c.localName === 'solidFill')
        : null;
      const srgb = solidFill
        ? Array.from(solidFill.getElementsByTagName('*')).find(
            (el) => el.localName === 'srgbClr',
          )
        : null;
      const noFill = spPr
        ? Array.from(spPr.children).some((c) => c.localName === 'noFill')
        : false;
      const fillColor = noFill
        ? 'transparent'
        : srgb?.getAttribute('val')
          ? `#${srgb.getAttribute('val')}`
          : '#EFF6FF';

      const ln = spPr ? Array.from(spPr.children).find((c) => c.localName === 'ln') : null;
      const lnSrgb = ln
        ? Array.from(ln.getElementsByTagName('*')).find((el) => el.localName === 'srgbClr')
        : null;
      const lnNoFill = ln
        ? Array.from(ln.children).some((c) => c.localName === 'noFill')
        : false;
      const strokeColor = lnNoFill
        ? 'transparent'
        : lnSrgb?.getAttribute('val')
          ? `#${lnSrgb.getAttribute('val')}`
          : '#94A3B8';
      const strokeWidthPx = Math.max(1, emuToPx(ln?.getAttribute('w'), 1.25));

      const txbx = Array.from(wsp.getElementsByTagName('*')).find(
        (el) => el.localName === 'txbxContent',
      );
      const text = txbx
        ? Array.from(txbx.getElementsByTagName('*'))
            .filter((el) => el.localName === 't')
            .map((el) => el.textContent || '')
            .join(' ')
            .trim()
        : '';

      documentShapes.push({
        kind: 'shape',
        shapeType,
        xPx,
        yPx,
        widthPx,
        heightPx,
        fillColor,
        strokeColor,
        strokeWidthPx,
        rotationDeg,
        text,
        textColor: '#0F172A',
        behindDoc,
      });
    }
  }

  return { headerWatermarks, documentShapes };
}

function getNominalPageHeightPx(section: HTMLElement, cssWidth: number): number {
  const minH = section.style.minHeight;
  if (minH) {
    const parsed = parseLengthToPx(minH, 0);
    if (parsed > 200) return parsed;
  }
  return Math.round(cssWidth * (11 / 8.5));
}

function applyOverlaysToPages(
  doc: Document,
  pages: HTMLElement[],
  overlays: { headerWatermarks: ExtractedOverlay[]; documentShapes: ExtractedFloatingShape[] },
) {
  pages.forEach((section, pageIdx) => {
    section.style.position = 'relative';
    section.style.overflow = 'hidden';
    section.style.boxShadow = 'none';
    section.style.marginBottom = '0';

    Array.from(section.children).forEach((child) => {
      const el = child as HTMLElement;
      const computedPos = el.style.position;
      if (!computedPos || computedPos === 'static') {
        el.style.position = 'relative';
      }
      if (!el.style.zIndex) {
        el.style.zIndex = '1';
      }
    });

    const rect = section.getBoundingClientRect();
    const cssWidth = Math.max(200, rect.width || section.scrollWidth || 816);
    const totalHeight = Math.max(200, rect.height || section.scrollHeight || 1056);
    const nominalPageH = getNominalPageHeightPx(section, cssWidth);
    const sliceCount = Math.max(1, Math.ceil((totalHeight - 12) / nominalPageH));

    // Inject extracted watermarks for every logical page band in this section
    for (let s = 0; s < sliceCount; s += 1) {
      const bandTop = s * nominalPageH;
      const bandHeight = Math.min(nominalPageH, totalHeight - bandTop);

      for (const wm of overlays.headerWatermarks) {
        if (wm.kind === 'text') {
          const layer = doc.createElement('div');
          layer.style.position = 'absolute';
          layer.style.left = '0';
          layer.style.right = '0';
          layer.style.top = `${bandTop}px`;
          layer.style.height = `${bandHeight}px`;
          layer.style.display = 'flex';
          layer.style.alignItems = 'center';
          layer.style.justifyContent = 'center';
          layer.style.pointerEvents = 'none';
          layer.style.zIndex = '0';

          const span = doc.createElement('div');
          span.textContent = wm.text;
          span.style.fontFamily = wm.fontFamily;
          span.style.fontSize = `${wm.fontSizePx}px`;
          span.style.fontWeight = '600';
          span.style.color = wm.color;
          span.style.opacity = String(wm.opacity);
          span.style.transform = `rotate(${wm.rotationDeg}deg)`;
          span.style.whiteSpace = 'nowrap';
          span.style.letterSpacing = '0.04em';
          span.style.userSelect = 'none';

          layer.appendChild(span);
          section.insertBefore(layer, section.firstChild);
        } else if (wm.kind === 'image') {
          if (s === 0) {
            const existingImgs = Array.from(section.querySelectorAll('header img, header image'));
            const alreadyRendered = existingImgs.some((imgEl) => {
              const src =
                imgEl.getAttribute('src') ||
                imgEl.getAttribute('href') ||
                imgEl.getAttribute('xlink:href') ||
                '';
              return src.slice(0, 80) === wm.dataUrl.slice(0, 80);
            });
            if (alreadyRendered) continue;
          }

          const layer = doc.createElement('div');
          layer.style.position = 'absolute';
          layer.style.left = '0';
          layer.style.right = '0';
          layer.style.top = `${bandTop}px`;
          layer.style.height = `${bandHeight}px`;
          layer.style.display = 'flex';
          layer.style.alignItems = 'center';
          layer.style.justifyContent = 'center';
          layer.style.pointerEvents = 'none';
          layer.style.zIndex = '0';

          const img = doc.createElement('img');
          img.src = wm.dataUrl;
          img.style.width = `${wm.widthPx}px`;
          img.style.height = `${wm.heightPx}px`;
          img.style.objectFit = 'contain';
          img.style.opacity = String(wm.opacity);
          img.style.transform = `rotate(${wm.rotationDeg}deg)`;

          layer.appendChild(img);
          section.insertBefore(layer, section.firstChild);
        }
      }
    }

    // Inject DrawingML shapes on page 1 if not already rendered inside DOM
    if (pageIdx === 0 && overlays.documentShapes.length > 0) {
      for (const shape of overlays.documentShapes) {
        if (shape.text && (section.textContent || '').includes(shape.text)) {
          continue;
        }
        const box = doc.createElement('div');
        box.style.position = 'absolute';
        box.style.left = `${Math.max(0, shape.xPx)}px`;
        box.style.top = `${Math.max(0, shape.yPx)}px`;
        box.style.width = `${shape.widthPx}px`;
        box.style.height = `${shape.heightPx}px`;
        box.style.backgroundColor = shape.fillColor;
        box.style.border = `${shape.strokeWidthPx}px solid ${shape.strokeColor}`;
        box.style.borderRadius =
          shape.shapeType === 'ellipse'
            ? '9999px'
            : shape.shapeType === 'roundRect'
              ? '10px'
              : '0px';
        box.style.transform = shape.rotationDeg ? `rotate(${shape.rotationDeg}deg)` : '';
        box.style.display = 'flex';
        box.style.alignItems = 'center';
        box.style.justifyContent = 'center';
        box.style.padding = '8px';
        box.style.boxSizing = 'border-box';
        box.style.zIndex = shape.behindDoc ? '0' : '2';
        box.style.fontSize = '11pt';
        box.style.color = shape.textColor;
        if (shape.text) {
          box.textContent = shape.text;
        }
        section.appendChild(box);
      }
    }
  });
}

async function waitForImages(doc: Document): Promise<void> {
  const imgs = Array.from(doc.querySelectorAll('img'));
  await Promise.all(
    imgs.map((img) => {
      if (img.complete) return Promise.resolve();
      return new Promise<void>((resolve) => {
        img.addEventListener('load', () => resolve(), { once: true });
        img.addEventListener('error', () => resolve(), { once: true });
      });
    }),
  );
}

function canvasToBytes(canvas: HTMLCanvasElement, useJpeg: boolean): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      async (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode rendered page image.'));
          return;
        }
        const buf = await blob.arrayBuffer();
        resolve(new Uint8Array(buf));
      },
      useJpeg ? 'image/jpeg' : 'image/png',
      useJpeg ? 0.93 : undefined,
    );
  });
}

export async function convertDocxToPdf(docxBuffer: ArrayBuffer): Promise<Uint8Array> {
  const overlays = await extractOverlaysFromDocx(docxBuffer);

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.left = '-12000px';
  iframe.style.top = '0';
  iframe.style.width = '1200px';
  iframe.style.height = '1600px';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  try {
    const iframeDoc = iframe.contentDocument;
    if (!iframeDoc) {
      throw new Error('Could not initialize isolated DOCX rendering frame.');
    }

    iframeDoc.open();
    iframeDoc.write(
      '<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:#ffffff;}</style></head><body><div id="docx-styles"></div><div id="docx-root"></div></body></html>',
    );
    iframeDoc.close();

    const styleContainer = iframeDoc.getElementById('docx-styles') as HTMLElement;
    const bodyContainer = iframeDoc.getElementById('docx-root') as HTMLElement;

    await renderAsync(docxBuffer, bodyContainer, styleContainer, {
      className: 'docx',
      inWrapper: false,
      hideWrapperOnPrint: false,
      ignoreWidth: false,
      ignoreHeight: false,
      ignoreFonts: false,
      breakPages: true,
      ignoreLastRenderedPageBreak: false,
      experimental: true,
      trimXmlDeclaration: true,
      useBase64URL: true,
      renderHeaders: true,
      renderFooters: true,
      renderFootnotes: true,
      renderEndnotes: true,
      renderChanges: false,
      renderComments: false,
      renderAltChunks: true,
      debug: false,
    });

    const renderedPages = Array.from(
      bodyContainer.querySelectorAll('section.docx'),
    ) as HTMLElement[];

    const targetPages = renderedPages.length > 0 ? renderedPages : [bodyContainer];

    applyOverlaysToPages(iframeDoc, targetPages, overlays);
    await waitForImages(iframeDoc);
    if (iframeDoc.fonts?.ready) {
      await iframeDoc.fonts.ready;
    }

    const pdfDoc = await PDFDocument.create();
    const scale = 2;

    // Estimate total logical pages to pick PNG vs high-quality JPEG
    let estimatedTotalPages = 0;
    for (const p of targetPages) {
      const r = p.getBoundingClientRect();
      const w = Math.max(200, r.width || p.scrollWidth || 816);
      const h = Math.max(200, r.height || p.scrollHeight || 1056);
      const nomH = getNominalPageHeightPx(p, w);
      estimatedTotalPages += Math.max(1, Math.ceil((h - 12) / nomH));
    }
    const useJpeg = estimatedTotalPages > 6;

    for (const pageEl of targetPages) {
      const rect = pageEl.getBoundingClientRect();
      const cssWidth = Math.max(200, Math.round(rect.width || pageEl.scrollWidth || 816));
      const cssHeight = Math.max(200, Math.round(rect.height || pageEl.scrollHeight || 1056));
      const nominalPageH = Math.round(getNominalPageHeightPx(pageEl, cssWidth));

      const fullCanvas = await html2canvas(pageEl, {
        scale,
        useCORS: true,
        allowTaint: true,
        backgroundColor: '#ffffff',
        width: cssWidth,
        height: cssHeight,
        windowWidth: cssWidth,
        windowHeight: cssHeight,
        logging: false,
      });

      const sliceCount =
        cssHeight > nominalPageH * 1.08
          ? Math.max(1, Math.ceil((cssHeight - 12) / nominalPageH))
          : 1;

      if (sliceCount === 1) {
        const pageW_pt = (cssWidth * 72) / 96;
        const pageH_pt = (cssHeight * 72) / 96;
        const pdfPage = pdfDoc.addPage([pageW_pt, pageH_pt]);
        const bytes = await canvasToBytes(fullCanvas, useJpeg);
        const embedded = useJpeg ? await pdfDoc.embedJpg(bytes) : await pdfDoc.embedPng(bytes);
        pdfPage.drawImage(embedded, { x: 0, y: 0, width: pageW_pt, height: pageH_pt });
      } else {
        for (let s = 0; s < sliceCount; s += 1) {
          const srcY_px = s * nominalPageH * scale;
          const remainingH_px = fullCanvas.height - srcY_px;
          const sliceH_px = Math.min(nominalPageH * scale, remainingH_px);
          if (sliceH_px <= 10) continue;

          const sliceCanvas = document.createElement('canvas');
          sliceCanvas.width = fullCanvas.width;
          sliceCanvas.height = nominalPageH * scale;
          const ctx = sliceCanvas.getContext('2d')!;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
          ctx.drawImage(
            fullCanvas,
            0,
            srcY_px,
            fullCanvas.width,
            sliceH_px,
            0,
            0,
            fullCanvas.width,
            sliceH_px,
          );

          const pageW_pt = (cssWidth * 72) / 96;
          const pageH_pt = (nominalPageH * 72) / 96;
          const pdfPage = pdfDoc.addPage([pageW_pt, pageH_pt]);
          const bytes = await canvasToBytes(sliceCanvas, useJpeg);
          const embedded = useJpeg ? await pdfDoc.embedJpg(bytes) : await pdfDoc.embedPng(bytes);
          pdfPage.drawImage(embedded, { x: 0, y: 0, width: pageW_pt, height: pageH_pt });
        }
      }
    }

    return await pdfDoc.save();
  } finally {
    document.body.removeChild(iframe);
  }
}
