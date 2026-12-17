import { useEffect, useRef, useState } from 'react';
import { Eraser, PenTool, Type, Upload, X } from 'lucide-react';

interface SignatureModalProps {
  mode: 'signature' | 'initials';
  defaultName: string;
  onClose: () => void;
  onAdopt: (dataUrl: string, textFallback: string) => void;
}

export function SignatureModal({
  mode,
  defaultName,
  onClose,
  onAdopt,
}: SignatureModalProps) {
  const [tab, setTab] = useState<'draw' | 'type' | 'upload'>('draw');
  const [inkColor, setInkColor] = useState<'#0F172A' | '#1D4ED8'>('#0F172A');
  const [typedText, setTypedText] = useState(
    mode === 'initials'
      ? defaultName
          .split(/\s+/)
          .filter(Boolean)
          .map((w) => w[0]?.toUpperCase() || '')
          .join('')
          .slice(0, 4) || 'SV'
      : defaultName || 'Signer',
  );
  const [hasDrawn, setHasDrawn] = useState(false);
  const [uploadedUrl, setUploadedUrl] = useState('');
  const [uploadError, setUploadError] = useState('');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }, [tab]);

  function getCanvasPoint(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    lastPointRef.current = getCanvasPoint(e);
    setHasDrawn(true);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current || !canvasRef.current || !lastPointRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;
    const pt = getCanvasPoint(e);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = mode === 'initials' ? 5 : 4.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(lastPointRef.current.x, lastPointRef.current.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    lastPointRef.current = pt;
  }

  function handlePointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    if (canvasRef.current?.hasPointerCapture(e.pointerId)) {
      canvasRef.current.releasePointerCapture(e.pointerId);
    }
    drawingRef.current = false;
    lastPointRef.current = null;
  }

  function clearCanvas() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  }

  function handleUploadFile(file: File | undefined) {
    setUploadError('');
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setUploadError('Please choose a PNG or JPG signature image.');
      return;
    }
    if (file.size > 1_000_000) {
      setUploadError('Image must be smaller than 1 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setUploadedUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  function renderTypedToPng(text: string): string {
    const offscreen = document.createElement('canvas');
    offscreen.width = 640;
    offscreen.height = 180;
    const ctx = offscreen.getContext('2d')!;
    ctx.clearRect(0, 0, offscreen.width, offscreen.height);
    ctx.fillStyle = inkColor;
    ctx.font = '600 84px "Caveat", cursive';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(text.trim(), offscreen.width / 2, offscreen.height / 2 + 4);
    return offscreen.toDataURL('image/png');
  }

  function handleConfirm() {
    if (tab === 'draw') {
      if (!hasDrawn || !canvasRef.current) return;
      onAdopt(canvasRef.current.toDataURL('image/png'), defaultName);
      return;
    }
    if (tab === 'type') {
      const clean = typedText.trim();
      if (!clean) return;
      onAdopt(renderTypedToPng(clean), clean);
      return;
    }
    if (tab === 'upload' && uploadedUrl) {
      onAdopt(uploadedUrl, defaultName);
    }
  }

  const canAdopt =
    (tab === 'draw' && hasDrawn) ||
    (tab === 'type' && typedText.trim().length > 0) ||
    (tab === 'upload' && uploadedUrl.length > 0);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {mode === 'initials' ? 'Adopt Your Initials' : 'Adopt Your Signature'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              This mark will be permanently flattened into the protected PDF.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg transition-colors"
            aria-label="Close signature dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 pt-4">
          <div className="flex items-center justify-between gap-4 border-b border-slate-200 pb-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setTab('draw')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  tab === 'draw'
                    ? 'bg-white text-slate-900 border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <PenTool className="w-3.5 h-3.5" />
                Draw
              </button>
              <button
                type="button"
                onClick={() => setTab('type')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  tab === 'type'
                    ? 'bg-white text-slate-900 border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Type className="w-3.5 h-3.5" />
                Type
              </button>
              <button
                type="button"
                onClick={() => setTab('upload')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  tab === 'upload'
                    ? 'bg-white text-slate-900 border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                Upload
              </button>
            </div>

            {tab !== 'upload' && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500">Ink:</span>
                <button
                  type="button"
                  onClick={() => setInkColor('#0F172A')}
                  className={`w-6 h-6 rounded-full bg-slate-900 border-2 ${
                    inkColor === '#0F172A' ? 'border-blue-600 ring-2 ring-blue-100' : 'border-white'
                  }`}
                  aria-label="Black ink"
                />
                <button
                  type="button"
                  onClick={() => setInkColor('#1D4ED8')}
                  className={`w-6 h-6 rounded-full bg-blue-700 border-2 ${
                    inkColor === '#1D4ED8' ? 'border-blue-600 ring-2 ring-blue-100' : 'border-white'
                  }`}
                  aria-label="Cobalt ink"
                />
              </div>
            )}
          </div>
        </div>

        <div className="p-6">
          {tab === 'draw' && (
            <div>
              <div className="relative bg-slate-50 border border-slate-200 rounded-lg overflow-hidden">
                <canvas
                  ref={canvasRef}
                  width={800}
                  height={240}
                  className="w-full h-44 cursor-crosshair touch-none block"
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                />
                {!hasDrawn && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-slate-400">
                    Sign smoothly here using mouse, trackpad, or touch
                  </div>
                )}
              </div>
              <div className="flex justify-end mt-2">
                <button
                  type="button"
                  onClick={clearCanvas}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  <Eraser className="w-3.5 h-3.5" />
                  Clear Pad
                </button>
              </div>
            </div>
          )}

          {tab === 'type' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  {mode === 'initials' ? 'Your Initials' : 'Full Legal Name'}
                </label>
                <input
                  type="text"
                  value={typedText}
                  onChange={(e) => setTypedText(e.target.value)}
                  maxLength={mode === 'initials' ? 6 : 60}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                  placeholder={mode === 'initials' ? 'e.g. JD' : 'e.g. Jordan Mercer'}
                />
              </div>
              <div className="h-32 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-center px-6">
                <span
                  className="text-5xl select-none"
                  style={{ fontFamily: '"Caveat", cursive', color: inkColor }}
                >
                  {typedText.trim() || 'Preview'}
                </span>
              </div>
            </div>
          )}

          {tab === 'upload' && (
            <div className="space-y-3">
              <label className="flex flex-col items-center justify-center h-40 border border-dashed border-slate-300 rounded-lg bg-slate-50 hover:bg-slate-100/70 cursor-pointer transition-colors p-4 text-center">
                <Upload className="w-6 h-6 text-slate-400 mb-2" />
                <span className="text-sm font-medium text-slate-700">
                  Choose a PNG or JPG signature image
                </span>
                <span className="text-xs text-slate-500 mt-1">Max size 1 MB</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  className="hidden"
                  onChange={(e) => handleUploadFile(e.target.files?.[0])}
                />
              </label>
              {uploadError && <p className="text-xs text-red-600">{uploadError}</p>}
              {uploadedUrl && (
                <div className="h-24 bg-white border border-slate-200 rounded-lg flex items-center justify-center p-2">
                  <img
                    src={uploadedUrl}
                    alt="Uploaded signature preview"
                    className="max-h-full object-contain"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 bg-slate-50 border-t border-slate-200">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 hover:text-slate-900 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canAdopt}
            onClick={handleConfirm}
            className="px-5 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Adopt and Apply
          </button>
        </div>
      </div>
    </div>
  );
}
