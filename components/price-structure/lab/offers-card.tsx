"use client";

import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { newId } from "@/price-structure/engine/ids";
import { baseOffer, OFFER_TEMPLATES } from "@/price-structure/engine/sample";
import type { Offer, Product, VersionData } from "@/price-structure/engine/types";
import { SectionCard } from "../section-card";
import { OfferEditor } from "./offer-editor";

/**
 * The offers card (Studio, 2026-12-26): a template select + "+ Add offer",
 * then a row per offer with what it leaves; the chosen one is open for
 * editing. Drag a row by its handle, or use the ↑ ↓ of the open one: the order
 * is saved and used on every page.
 */
export function OffersCard({
  product,
  data,
  selectedOfferId,
  onSelect,
  onChangeOffers,
  onDeleteOffer,
  readOnly = false,
}: {
  product: Product;
  data: VersionData;
  selectedOfferId: string | null;
  onSelect: (offerId: string) => void;
  onChangeOffers: (fn: (offers: Offer[]) => Offer[]) => void;
  onDeleteOffer: (offerId: string) => void;
  readOnly?: boolean;
}) {
  const [template, setTemplate] = useState(OFFER_TEMPLATES[0]!.key);
  const [dragging, setDragging] = useState<string | null>(null);

  const add = () => {
    const t = OFFER_TEMPLATES.find((x) => x.key === template) ?? OFFER_TEMPLATES[0]!;
    const first = product.offers[0];
    const offer = baseOffer({
      name: t.name,
      mechanic: t.mechanic,
      cpaUsd: first?.cpaUsd ?? 20,
      platformRoas: first?.platformRoas ?? 4,
      adMode: first?.adMode ?? "cpa",
      targetMargin: first?.targetMargin ?? 0.4,
    });
    onChangeOffers((offers) => [...offers, offer]);
    open(offer.id);
  };

  const move = (id: string, delta: number) =>
    onChangeOffers((offers) => {
      const i = offers.findIndex((o) => o.id === id);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= offers.length) return offers;
      const next = [...offers];
      const [item] = next.splice(i, 1);
      next.splice(j, 0, item!);
      return next;
    });

  const dropOn = (targetId: string) => {
    const from = dragging;
    setDragging(null);
    if (!from || from === targetId) return;
    onChangeOffers((offers) => {
      const keys = offers.map((o) => o.id);
      const fi = keys.indexOf(from);
      const ti = keys.indexOf(targetId);
      if (fi < 0 || ti < 0) return offers;
      const next = [...offers];
      const [item] = next.splice(fi, 1);
      next.splice(ti, 0, item!);
      return next;
    });
  };

  const duplicate = (id: string) =>
    onChangeOffers((offers) => {
      const i = offers.findIndex((o) => o.id === id);
      const src = offers[i];
      if (!src) return offers;
      const copy: Offer = { ...src, id: newId(), name: `${src.name} (copy)` };
      const next = [...offers];
      next.splice(i + 1, 0, copy);
      queueMicrotask(() => open(copy.id));
      return next;
    });

  const patch = (id: string, fn: (o: Offer) => Offer) => onChangeOffers((offers) => offers.map((o) => (o.id === id ? fn(o) : o)));

  // The row that was clicked (or the offer just added or copied) becomes the editor, and the one that was open
  // closes above it: the keyboard goes on inside it, and it stays in sight.
  const opened = useRef<string | null>(null);
  const open = (id: string) => {
    opened.current = id;
    onSelect(id);
  };
  useEffect(() => {
    if (!selectedOfferId || opened.current !== selectedOfferId) return;
    opened.current = null;
    const el = document.getElementById(`offer-${selectedOfferId}`);
    if (!el) return;
    el.focus({ preventScroll: true });
    const top = el.getBoundingClientRect().top;
    if (top < 96 || top > window.innerHeight - 200) window.scrollTo({ top: top + window.scrollY - 96, behavior: "smooth" });
  }, [selectedOfferId]);

  return (
    <SectionCard
      title="Offers"
      subtitle="SAR per delivered order"
      actions={
        readOnly ? undefined : (
        <>
          <Select value={template} onValueChange={setTemplate}>
            <SelectTrigger size="sm" className="h-8 max-w-44 text-xs" aria-label="Offer template">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {OFFER_TEMPLATES.map((t) => (
                <SelectItem key={t.key} value={t.key}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button type="button" size="sm" variant="outline" onClick={add}>
            <Plus aria-hidden /> Add offer
          </Button>
        </>
        )
      }
      contentClassName="space-y-3"
    >
      {product.offers.length === 0 ? (
        <p className="text-xs text-ink-2">No offers yet: add one from a template above.</p>
      ) : (
        <ol className="space-y-2.5">
          {product.offers.map((o, i) => (
            <li key={o.id} onDragOver={(e) => dragging && e.preventDefault()} onDrop={() => dropOn(o.id)} className={cn(dragging === o.id && "opacity-50")}>
              <OfferEditor
                index={i}
                count={product.offers.length}
                product={product}
                offer={o}
                data={data}
                selected={o.id === selectedOfferId}
                onSelect={() => open(o.id)}
                onChange={(fn) => patch(o.id, fn)}
                onMove={(delta) => move(o.id, delta)}
                onDrag={(on) => setDragging(on ? o.id : null)}
                onDuplicate={() => duplicate(o.id)}
                onDelete={() => onDeleteOffer(o.id)}
                readOnly={readOnly}
              />
            </li>
          ))}
        </ol>
      )}
    </SectionCard>
  );
}
