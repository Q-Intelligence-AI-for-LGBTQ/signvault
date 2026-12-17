import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';

interface PdfPageCanvasProps {
  pdfDoc: PDFDocumentProxy;
  pageIndex: number;
  zoom: number;
  onDropField?: (
    e: React.DragEvent<HTMLDivElement>,
    pageIndex: number,
    rect: DOMRect,
  ) => void;
  onPageClick?: (e: React.MouseEvent<HTMLDivElement>, pageIndex: number, rect: DOMRect) => void;
  children?: ReactNode;
}

export function PdfPageCanvas({
  pdfDoc,
  pageIndex,
  zoom,
  onDropField,
  onPageClick,
  children,
}: PdfPageCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [dimensions, setDimensions] = useState<{ width: number; height: number }>({
    width: Math.round(740 * zoom),
    height: Math.round(958 * zoom),
  });
  const [isDragOver, setIsDragOver] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;

    async function renderPage() {
      const page = await pdfDoc.getPage(pageIndex + 1);
      if (cancelled) return;

      const baseViewport = page.getViewport({ scale: 1 });
      const targetCssWidth = 740 * zoom;
      const scale = targetCssWidth / baseViewport.width;
      const viewport = page.getViewport({ scale });

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const canvas = canvasRef.current;
      if (!canvas) return;

      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;

      setDimensions({
        width: Math.floor(viewport.width),
        height: Math.floor(viewport.height),
      });

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      renderTask = page.render({
        canvasContext: ctx,
        viewport,
        canvas,
      });
      try {
        await renderTask.promise;
      } catch {
        // Ignore cancellation errors on rapid zoom change
      }
    }

    renderPage();

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // Ignore
        }
      }
    };
  }, [pdfDoc, pageIndex, zoom]);

  return (
    <div className="flex flex-col items-center">
      <div className="w-full max-w-full flex items-center justify-between mb-2 px-1" style={{ width: dimensions.width }}>
        <span className="text-xs font-mono tabular-nums text-slate-500">
          Page {pageIndex + 1} of {pdfDoc.numPages}
        </span>
      </div>
      <div
        ref={containerRef}
        style={{ width: dimensions.width, height: dimensions.height }}
        className={`relative bg-white border transition-colors select-none ${
          isDragOver ? 'border-blue-600 ring-2 ring-blue-100' : 'border-slate-200'
        }`}
        onDragOver={(e) => {
          if (!onDropField) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          if (!isDragOver) setIsDragOver(true);
        }}
        onDragLeave={() => {
          if (isDragOver) setIsDragOver(false);
        }}
        onDrop={(e) => {
          setIsDragOver(false);
          if (!onDropField || !containerRef.current) return;
          e.preventDefault();
          onDropField(e, pageIndex, containerRef.current.getBoundingClientRect());
        }}
        onClick={(e) => {
          if (!onPageClick || !containerRef.current) return;
          if (e.target === containerRef.current || e.target === canvasRef.current) {
            onPageClick(e, pageIndex, containerRef.current.getBoundingClientRect());
          }
        }}
      >
        <canvas ref={canvasRef} className="block pointer-events-none" />
        <div className="absolute inset-0">{children}</div>
      </div>
    </div>
  );
}
