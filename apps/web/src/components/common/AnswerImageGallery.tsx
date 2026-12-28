import { useEffect, useRef, useState } from 'react';
import { fetchAnswerImage } from '../../lib/media-api';
import { Button } from '../ui/button';

export function AnswerImageGallery({
  mediaIds = [],
  onRemove,
  disabled,
}: {
  mediaIds?: readonly string[];
  onRemove?: (mediaId: string) => void;
  disabled?: boolean;
}) {
  if (!mediaIds.length) return null;

  return (
    <ol aria-label="Ảnh đính kèm câu trả lời" className="flex flex-wrap gap-3">
      {mediaIds.map((mediaId, index) => (
        <li key={mediaId} className="w-24 space-y-1">
          <AnswerImage mediaId={mediaId} number={index + 1} />
          {onRemove && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={disabled}
              className="w-full"
              aria-label={`Xóa ảnh ${index + 1}`}
              onClick={() => onRemove(mediaId)}
            >
              Xóa ảnh
            </Button>
          )}
        </li>
      ))}
    </ol>
  );
}

function AnswerImage({ mediaId, number }: { mediaId: string; number: number }) {
  const [src, setSrc] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const label = `Ảnh đính kèm ${number}`;

  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    void fetchAnswerImage(mediaId, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setSrc(url);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [mediaId]);

  if (failed || !src) {
    return (
      <p className="text-xs text-slate-600">
        {failed ? `Không tải được ảnh ${number}` : `Đang tải ảnh ${number}…`}
      </p>
    );
  }

  return (
    <>
      <button
        type="button"
        className="block w-full overflow-hidden rounded-lg border border-slate-200 focus-visible:ring-2 focus-visible:ring-indigo-500"
        aria-label={`Mở ảnh ${number}`}
        onClick={() => dialog.current?.showModal()}
      >
        <img
          src={src}
          alt={label}
          className="aspect-square w-full object-contain"
          onError={() => setFailed(true)}
        />
      </button>
      <dialog
        ref={dialog}
        aria-label={label}
        onClose={() => setZoomed(false)}
        className="m-auto w-[calc(100%-2rem)] max-w-4xl rounded-xl bg-white p-3 backdrop:bg-black/70"
      >
        <div className="mb-2 flex flex-wrap justify-end gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => setZoomed(!zoomed)}>
            {zoomed ? 'Thu nhỏ' : 'Phóng to'}
          </Button>
          <form method="dialog">
            <Button size="sm">Đóng ảnh</Button>
          </form>
        </div>
        <div className="max-h-[70dvh] overflow-auto" tabIndex={0} aria-label="Vùng xem ảnh">
          {zoomed ? (
            <img src={src} alt={label} className="w-[200%] max-w-none" />
          ) : (
            <img
              src={src}
              alt={label}
              className="mx-auto max-h-[70dvh] max-w-full object-contain"
            />
          )}
        </div>
      </dialog>
    </>
  );
}
