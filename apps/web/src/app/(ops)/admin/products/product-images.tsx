"use client";

import { Frame, ImagePlus, Square, Star, Trash2 } from "lucide-react";
import Image from "next/image";
import { useActionState, useRef, useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, useConfirmForm } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import { MAX_UPLOAD_BYTES, shrinkImage } from "@/lib/client-image";
import { stageBox, stageImg } from "@/lib/product-stage";
import {
  deleteProductImageAction,
  makeMainImageAction,
  setImageColorAction,
  setImageFullBleedAction,
  uploadProductImage,
} from "./image-actions";

export interface ProductImageView {
  id: string;
  thumbUrl: string;
  fullUrl: string;
  /** صورة كاملة بلا منصة (D-148) */
  fullBleed: boolean;
  /** صورة لون معيّن (D-176) — أول صنف بذلك اللون، أو null = لكل الألوان */
  variantId: string | null;
}

export interface ImageColorOption {
  variantId: string;
  color: string;
  hex: string | null;
}

export function ProductImages({
  productId,
  images,
  canEdit,
  max,
  colors = [],
}: {
  productId: string;
  images: ProductImageView[];
  canEdit: boolean;
  max: number;
  /** ألوان المنتج — قائمة «لأي لون؟» تحت كل صورة تظهر إن كانت لونين فأكثر */
  colors?: ImageColorOption[];
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();

  async function upload(files: FileList) {
    const list = Array.from(files).slice(0, Math.max(0, max - images.length));
    const failed: string[] = [];
    for (const [i, original] of list.entries()) {
      setProgress(`جارٍ رفع الصورة ${i + 1} من ${list.length}…`);
      const file = await shrinkImage(original);
      // أكبر من الحد ← يتجاوز الطلب حد الخادم وتسقط الصفحة؛ نرفضها هنا برسالة واضحة
      if (file.size > MAX_UPLOAD_BYTES) {
        failed.push(`${original.name}: الصورة أكبر من 10 ميغابايت.`);
        continue;
      }
      const data = new FormData();
      data.append("file", file);
      const result = await uploadProductImage(productId, data);
      if (result.error) failed.push(`${original.name}: ${result.error}`);
    }
    if (files.length > list.length) failed.push(`الحد الأقصى ${max} صورة للمنتج.`);
    setErrors(failed);
    setProgress(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">الصور</h2>
          <p className="text-sm text-muted-foreground">
            الأولى هي الرئيسية (تظهر في القوائم والمتجر). {images.length} / {max}
          </p>
          <p className="text-xs text-muted-foreground">
            الصور تُعرض كاملة بخلفيتها كما صُوّرت. صورة مقصوصة الخلفية (بيضاء)؟ اختاري «بهامش» فتُعرض بهامش على أبيض.
          </p>
          {colors.length > 1 ? (
            <p className="text-xs text-muted-foreground">
              لكل صورة لونها: اختيار اللون في المتجر يعرض صورته. «لكل الألوان» للصور العامة.
            </p>
          ) : null}
        </div>
        {canEdit && images.length < max ? (
          <>
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              id="product-images"
              onChange={(e) => e.target.files?.length && startTransition(() => upload(e.target.files!))}
            />
            <Button type="button" variant="outline" disabled={pending} onClick={() => inputRef.current?.click()}>
              <ImagePlus aria-hidden /> إضافة صور
            </Button>
          </>
        ) : null}
      </div>

      {progress ? <Alert>{progress}</Alert> : null}
      {errors.length ? (
        <Alert variant="destructive">
          <ul className="flex flex-col gap-1">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      {images.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-muted-foreground">
          لا توجد صور بعد.
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {images.map((img, i) => (
            <li key={img.id} className="flex flex-col gap-2">
              <a
                href={img.fullUrl}
                target="_blank"
                rel="noreferrer"
                className={`relative block overflow-hidden rounded-xl border border-border ${stageBox(img.fullBleed)}`}
              >
                <Image
                  src={img.thumbUrl}
                  alt=""
                  width={400}
                  height={400}
                  unoptimized
                  className={`aspect-square w-full ${stageImg(img.fullBleed)}`}
                />
                {i === 0 ? (
                  <Badge variant="success" className="absolute start-2 top-2 bg-card">
                    الرئيسية
                  </Badge>
                ) : null}
              </a>
              {colors.length > 1 ? (
                <ImageColorSelect
                  productId={productId}
                  imageId={img.id}
                  value={colors.some((c) => c.variantId === img.variantId) ? img.variantId : null}
                  colors={colors}
                  disabled={!canEdit}
                />
              ) : null}
              {canEdit ? (
                <form action={setImageFullBleedAction}>
                  <input type="hidden" name="productId" value={productId} />
                  <input type="hidden" name="imageId" value={img.id} />
                  <input type="hidden" name="fullBleed" value={img.fullBleed ? "0" : "1"} />
                  <Button
                    type="submit"
                    variant="ghost"
                    size="sm"
                    className="w-full"
                    title={img.fullBleed ? "اعرضيها بهامش على أبيض" : "اعرضيها كاملة بخلفيتها"}
                  >
                    {img.fullBleed ? <Square aria-hidden /> : <Frame aria-hidden />}
                    {img.fullBleed ? "بهامش" : "صورة كاملة"}
                  </Button>
                </form>
              ) : null}
              {canEdit ? (
                <div className="flex gap-1">
                  {i > 0 ? (
                    <form action={makeMainImageAction} className="flex-1">
                      <input type="hidden" name="productId" value={productId} />
                      <input type="hidden" name="imageId" value={img.id} />
                      <Button type="submit" variant="ghost" size="sm" className="w-full" title="اجعليها الرئيسية">
                        <Star aria-hidden /> رئيسية
                      </Button>
                    </form>
                  ) : null}
                  <DeleteImageButton
                    productId={productId}
                    imageId={img.id}
                    thumbUrl={img.thumbUrl}
                    position={`الصورة ${i + 1} من ${images.length}`}
                    main={i === 0}
                    last={images.length === 1}
                  />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {colors.length > 1 ? <MissingColorImages colors={colors} images={images} /> : null}
    </section>
  );
}

function ImageColorSelect({
  productId,
  imageId,
  value,
  colors,
  disabled,
}: {
  productId: string;
  imageId: string;
  value: string | null;
  colors: ImageColorOption[];
  disabled: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const current = colors.find((c) => c.variantId === value);
  return (
    <label className="flex min-h-11 items-center gap-2 rounded-lg border border-border px-2 text-sm">
      <span
        aria-hidden
        className={`size-4 shrink-0 rounded-full ${current?.hex ? "border border-black/15" : "border-2 border-dashed border-muted-foreground/40"}`}
        style={current?.hex ? { backgroundColor: current.hex } : undefined}
      />
      <span className="sr-only">لون الصورة</span>
      <select
        value={value ?? ""}
        disabled={disabled || pending}
        onChange={(e) =>
          startTransition(async () => {
            const r = await setImageColorAction(productId, imageId, e.target.value || null);
            if (r.error) toast(r.error);
          })
        }
        className="min-w-0 flex-1 bg-transparent py-2 outline-none"
      >
        <option value="">لكل الألوان</option>
        {colors.map((c) => (
          <option key={c.variantId} value={c.variantId}>
            {c.color}
          </option>
        ))}
      </select>
    </label>
  );
}

/** تنبيه لطيف: ألوان بلا صورة خاصة تُعرض بصور «لكل الألوان» — لا يمنع شيئاً. */
function MissingColorImages({ colors, images }: { colors: ImageColorOption[]; images: ProductImageView[] }) {
  const linked = new Set(images.map((i) => i.variantId));
  const missing = colors.filter((c) => !linked.has(c.variantId));
  if (missing.length === 0 || images.length === 0) return null;
  return (
    <p className="rounded-xl bg-sand/25 px-3 py-2 text-sm">
      بلا صورة خاصة: {missing.map((c) => `«${c.color}»`).join("، ")} — تظهر لها صور «لكل الألوان».
    </p>
  );
}

// الإجراء لا يرجع حالة؛ الرسالة تظهر بعد الحذف (والزر نفسه يختفي مع الصورة)
const deleteImage = async (_prev: object, data: FormData) => {
  await deleteProductImageAction(data);
  toast("حُذفت الصورة.");
  return {};
};

function DeleteImageButton({
  productId,
  imageId,
  thumbUrl,
  position,
  main,
  last,
}: {
  productId: string;
  imageId: string;
  thumbUrl: string;
  position: string;
  main: boolean;
  /** الصورة الوحيدة — يبقى المنتج بلا صورة. */
  last: boolean;
}) {
  const [state, action, pending] = useActionState<{ error?: string }, FormData>(deleteImage, {});
  const confirm = useConfirmForm(action, state, pending);
  return (
    <form action={action} onSubmit={confirm.onSubmit} className={main ? "flex-1" : ""}>
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="imageId" value={imageId} />
      <Button type="submit" variant="ghost" size="sm" className="w-full text-destructive" aria-label="حذف الصورة">
        <Trash2 aria-hidden />
        {main ? "حذف" : null}
      </Button>
      <ConfirmDialog
        {...confirm.dialog}
        tone="danger"
        icon={Trash2}
        title="حذف هذه الصورة؟"
        description={
          last
            ? "هي الصورة الوحيدة — يبقى المنتج بلا صورة في المتجر حتى ترفعي غيرها."
            : main
              ? "تختفي من صفحة المنتج في المتجر، وتصير الصورة التالية هي الرئيسية."
              : "تختفي من صفحة المنتج في المتجر. باقي الصور تبقى."
        }
        confirmLabel="حذف الصورة"
        pendingLabel="جارٍ الحذف…"
      >
        <div className="flex items-center gap-3">
          <Image src={thumbUrl} alt="" width={56} height={56} unoptimized className="size-14 rounded-lg object-cover" />
          <span className="text-sm text-muted-foreground">{position}</span>
        </div>
      </ConfirmDialog>
    </form>
  );
}
