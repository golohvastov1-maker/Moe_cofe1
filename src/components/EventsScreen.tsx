import { useEffect, useMemo, useState } from "react";
import type { EventPlan, EventType, EventTypeInfo } from "../types";
import { compareProductCategories, eventTypeStyle, isWeighed } from "../types";
import { useStore } from "../store";
import { amountLabel, buildShopping, comparePurchasePlaces, daysUntilLabel, eventSummary, fmtDateShort, fmtMoney, ingredientCost, isGuestCountUnit, pieceAmountLabel, plural, scaleEventDish, shoppingPieceAmountLabel, shoppingStatusAmount, todayISO, uid } from "../utils";
import { DangerConfirm, EmptyState, Field, Modal, Segmented, ShoppingAmountInput, ShoppingStatusActions, Stepper, StepperInput, inputCls, useToast } from "./UI";
import { IcCalendar, IcPlus, IcSearch, IcX, IcDoc, IcDownload, IcPrinter } from "./Icons";
import { MultiShoppingPreview } from "./PrintDocs";
import type { CombinedShoppingList } from "../types";

export function EventsScreen({ onOpen }: { onOpen: (id: string) => void }) {
  const { state, deleteEvent, deleteCombinedShoppingList } = useStore();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [eventTypesOpen, setEventTypesOpen] = useState(false);
  const [editing, setEditing] = useState<EventPlan | null>(null);
  const [q, setQ] = useState("");
  const [typeFilter, setTypeFilter] = useState<EventType | "все">("все");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [showPast, setShowPast] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [multiOpen, setMultiOpen] = useState(false);
  const [viewingList, setViewingList] = useState<CombinedShoppingList | null>(null);
  const [today, setToday] = useState(todayISO);
  useEffect(() => {
    const now = new Date();
    const nextMidnight = new Date(now);
    nextMidnight.setHours(24, 0, 0, 0);
    const timer = window.setTimeout(() => setToday(todayISO()), nextMidnight.getTime() - now.getTime());
    return () => window.clearTimeout(timer);
  }, [today]);
  const toggleSelect = (id: string) => setSelected((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]));
  const selectedEvents = selected.map((id) => state.events.find((e) => e.id === id)).filter((e): e is EventPlan => !!e && e.date >= today);
  const hasFilters = q !== "" || typeFilter !== "все" || from !== "" || to !== "";
  const filtered = useMemo(() => state.events.filter((e) => { const okQ = !q || e.name.toLowerCase().includes(q.trim().toLowerCase()); const knownType = state.eventTypes.some((eventType) => eventType.name === typeFilter); const okT = typeFilter === "все" || !knownType || e.type === typeFilter; const okFrom = !from || e.date >= from; const okTo = !to || e.date <= to; return okQ && okT && okFrom && okTo; }).sort((a, b) => a.date.localeCompare(b.date)), [state.events, state.eventTypes, q, typeFilter, from, to]);
  const visibleEvents = filtered.filter((event) => showPast ? event.date < today : event.date >= today);
  const upcomingCount = state.events.filter((e) => e.date >= today).length;
  const pastCount = state.events.length - upcomingCount;
  return (
    <section className="px-5 pb-8 pt-6 md:px-8">
      <header className="reveal flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="font-display text-[26px] leading-none text-cream">Мероприятия</h1><p className="mt-2 text-[13px] text-sage">{upcomingCount} предстоящих · {pastCount} прошедших · меню, услуги, скидки и документы</p></div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setEventTypesOpen(true)} className="tap rounded-[12px] border border-line bg-pine-800 px-3.5 py-2.5 text-[12px] font-semibold text-sage hover:border-mint/50 hover:text-mint">Типы мероприятий</button>
          <button onClick={() => { setEditing(null); setOpen(true); }} className="tap flex items-center gap-2 rounded-[12px] bg-gradient-to-br from-saffron to-amber-500 px-4 py-2.5 font-display text-[12px] font-bold text-pine-950 shadow-lg shadow-saffron/20 hover:scale-105"><IcPlus size={16} /> Мероприятие</button>
        </div>
      </header>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <div className="relative w-full grow sm:min-w-[190px] sm:max-w-[260px]"><IcSearch size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sage" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Название…" className={inputCls + " pl-10"} /></div>
        <Segmented options={[{ value: "все", label: "Все" }, ...state.eventTypes.map((eventType) => ({ value: eventType.name, label: eventType.name }))]} value={typeFilter} onChange={setTypeFilter} />
        <div className="grid w-full grid-cols-2 gap-2 sm:w-auto sm:flex sm:items-center sm:gap-1.5">
          <label className="min-w-0 text-[10px] font-semibold text-sage sm:flex sm:items-center sm:gap-1.5 sm:text-[12px]"><span>С</span><input aria-label="Дата начала" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={inputCls + " mt-1 min-w-0 py-2 text-[12px] sm:mt-0 sm:w-[138px] sm:text-[12.5px]"} /></label>
          <label className="min-w-0 text-[10px] font-semibold text-sage sm:flex sm:items-center sm:gap-1.5 sm:text-[12px]"><span>По</span><input aria-label="Дата окончания" type="date" value={to} onChange={(e) => setTo(e.target.value)} className={inputCls + " mt-1 min-w-0 py-2 text-[12px] sm:mt-0 sm:w-[138px] sm:text-[12.5px]"} /></label>
        </div>
        {hasFilters && <button onClick={() => { setQ(""); setTypeFilter("все"); setFrom(""); setTo(""); }} className="tap rounded-full border border-line px-3 py-1.5 text-[11.5px] font-semibold text-sage hover:text-coral">Сбросить</button>}
      </div>
      {state.events.length === 0 ? (<EmptyState icon={<IcCalendar size={24} />} title="Мероприятий пока нет" text="Создайте событие." action={<button onClick={() => { setEditing(null); setOpen(true); }} className="tap rounded-full bg-saffron px-5 py-2.5 font-display text-[12px] font-bold text-pine-950">Новое мероприятие</button>} />) : (
        <>
          <div className="mt-5 grid grid-cols-2 gap-2 rounded-[13px] border border-line bg-pine-850 p-1">
            <button onClick={() => setShowPast(false)} aria-pressed={!showPast} className={`tap rounded-[10px] px-3 py-2.5 text-[12px] font-semibold transition-colors ${!showPast ? "bg-saffron text-pine-950" : "text-sage hover:text-cream"}`}>Предстоящие · {upcomingCount}</button>
            <button onClick={() => { setShowPast(true); setSelected([]); }} aria-pressed={showPast} className={`tap rounded-[10px] px-3 py-2.5 text-[12px] font-semibold transition-colors ${showPast ? "bg-saffron text-pine-950" : "text-sage hover:text-cream"}`}>Прошедшие · {pastCount}</button>
          </div>
          {visibleEvents.length === 0 ? (
            <p className="reveal mt-8 text-center text-[13px] text-sage">
              {filtered.length === 0
                ? "По выбранным фильтрам мероприятий нет"
                : showPast ? "Прошедших мероприятий пока нет" : "Предстоящих мероприятий нет"}
            </p>
          ) : (
        <div className="reveal mt-4 overflow-hidden rounded-[16px] border border-line bg-pine-850">
          {visibleEvents.map((e, i) => {
            const sum = eventSummary(e, state.recipes, state.products, state.eventTypes);
            const st = eventTypeStyle(e.type);
            const past = e.date < today;
            const isSel = selected.includes(e.id);
            const [day, mon] = fmtDateShort(e.date).split(" ");
            return (
              <div key={e.id} role="button" tabIndex={0} onClick={() => onOpen(e.id)} className={`reveal group grid cursor-pointer grid-cols-[26px_52px_1fr_auto] items-center gap-3 px-4 py-3 hover:bg-pine-800/70 md:grid-cols-[30px_120px_1fr_110px_170px_96px] ${i > 0 ? "border-t border-line/70" : ""} ${past ? "opacity-70" : ""} ${isSel ? "bg-saffron/6" : ""}`} style={{ animationDelay: `${Math.min(i * 45, 400)}ms` }}>
                {past ? <span aria-hidden className="grid place-items-center text-[11px] text-sage">✓</span> : <button onClick={(ev) => { ev.stopPropagation(); toggleSelect(e.id); }} aria-label="В общий список закупок" className="tap grid place-items-center">
                  <span className={`grid h-[22px] w-[22px] place-items-center rounded-[7px] border transition-all ${isSel ? "anim-pop border-saffron bg-saffron text-pine-950" : "border-pine-500 text-transparent hover:border-saffron/60"}`}><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg></span>
                </button>}
                <div className="grid h-[46px] w-[52px] place-items-center rounded-[11px] border border-line bg-pine-800 text-center"><div><p className="font-display text-[15px] leading-none text-saffron">{day}</p><p className="mt-0.5 text-[8.5px] font-bold uppercase tracking-wide text-sage">{mon}</p></div></div>
                <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="truncate text-[13.5px] font-semibold text-cream">{e.name}</p><span className="inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.05em]" style={{ color: st.fg, background: st.bg }}>{e.type}</span></div><p className="mt-0.5 text-[11px] text-sage">{fmtDateShort(e.date)} · {daysUntilLabel(e.date)} · {e.dishes.length} {plural(e.dishes.length, ["блюдо", "блюда", "блюд"])}<span className="md:hidden"> · {e.guests} {plural(e.guests, ["гость", "гостя", "гостей"])} · {e.tablesCount} {plural(e.tablesCount, ["стол", "стола", "столов"])}</span></p></div>
                <div className="hidden text-right md:block"><p className="font-display text-[14px] text-cream">{e.guests}</p></div>
                <div className="text-right"><p className="font-display text-[15px] font-bold leading-tight text-saffron">{fmtMoney(sum.grand)}</p><p className="hidden text-[10px] text-sage md:block">≈ {fmtMoney(sum.perGuest)}/гостя</p></div>
                <div className="hidden md:flex items-center justify-end gap-1 opacity-50 group-hover:opacity-100" onClick={(ev) => ev.stopPropagation()}><DangerConfirm onConfirm={() => { deleteEvent(e.id); toast("Мероприятие удалено", "del"); }} /></div>
              </div>
            );
          })}
        </div>
          )}
        </>
      )}
      {selectedEvents.length > 0 && (
        <div className="anim-modal fixed inset-x-0 bottom-[calc(5rem_+_env(safe-area-inset-bottom))] z-40 mx-auto flex w-[calc(100%-24px)] max-w-[600px] items-center gap-2.5 rounded-[16px] border border-saffron/30 bg-pine-850/95 px-4 py-3 shadow-[0_18px_50px_rgba(0,0,0,0.55)] backdrop-blur-md md:bottom-6">
          <p className="min-w-0 grow truncate text-[12.5px] font-semibold text-cream">Выбрано: {selectedEvents.length} <span className="font-normal text-sage">{selectedEvents.length === 1 ? "— отметьте ещё одно" : plural(selectedEvents.length, ["мероприятие", "мероприятия", "мероприятий"])}</span></p>
          <button onClick={() => setSelected([])} aria-label="Сбросить выбор" className="tap grid h-9 w-9 shrink-0 place-items-center rounded-[11px] border border-line text-sage hover:text-coral"><IcX size={15} /></button>
          <button onClick={() => setMultiOpen(true)} disabled={selectedEvents.length < 2} className="tap flex shrink-0 items-center gap-2 rounded-[12px] bg-saffron px-3 py-2.5 font-display text-[11px] font-bold text-pine-950 hover:brightness-110 disabled:opacity-35 sm:px-4 sm:text-[12px]"><span className="sm:hidden">Общий список</span><span className="hidden sm:inline">Общий список закупок</span></button>
        </div>
      )}
      {state.combinedShoppingLists.length > 0 && (
        <div className="reveal mt-6">
          <h2 className="mb-3 font-display text-[18px] text-cream">Общие списки закупок</h2>
          <div className="space-y-2">
            {state.combinedShoppingLists.map((list) => (
              <div key={list.id} className="reveal flex items-center gap-3 rounded-[14px] border border-line bg-pine-800 p-3.5">
                <IcDoc size={20} className="text-saffron shrink-0" />
                <div className="min-w-0 grow">
                  <p className="truncate text-[13.5px] font-semibold text-cream">{list.name}</p>
                  <p className="mt-0.5 text-[11px] text-sage">
                    {list.eventIds.length} {plural(list.eventIds.length, ["мероприятие", "мероприятия", "мероприятий"])} · {list.items.length} позиций · {list.items.filter((item) => (item.boughtAmount ?? (item.bought ? item.amount : 0)) + (item.inStockAmount ?? (item.inStock ? item.amount : 0)) > 0).length} отмечено
                  </p>
                </div>
                <button
                  onClick={() => setViewingList(list)}
                  className="tap rounded-[10px] border border-line px-3 py-1.5 text-[11px] font-semibold text-sage hover:border-saffron/50 hover:text-saffron"
                >
                  Открыть
                </button>
                <DangerConfirm
                  onConfirm={() => {
                    deleteCombinedShoppingList(list.id);
                    toast("Список удалён", "del");
                  }}
                />
              </div>
            ))}
          </div>
        </div>
      )}
      <EventSheet open={open} onClose={() => setOpen(false)} editing={editing} />
      <EventTypesManager open={eventTypesOpen} onClose={() => setEventTypesOpen(false)} />
      {multiOpen && selectedEvents.length > 0 && <MultiShoppingPreview events={selectedEvents} onClose={() => setMultiOpen(false)} />}
      {viewingList && <CombinedShoppingListView list={viewingList} onClose={() => setViewingList(null)} />}
    </section>
  );
}

function CombinedShoppingListView({ list, onClose }: { list: CombinedShoppingList; onClose: () => void }) {
  const { state, setCombinedShoppingAmount, setPurchasePlace } = useStore();
  const toast = useToast();
  const [sortMode, setSortMode] = useState<"category" | "place">("category");
  const [groupFilter, setGroupFilter] = useState("all");
  const currentList = state.combinedShoppingLists.find((entry) => entry.id === list.id) ?? list;

  const updatePlace = (productId: string, place: string) => {
    const item = currentList.items.find((entry) => entry.productId === productId);
    if (!item) return;
    const eventIds = item.usedIn.length > 0
      ? item.usedIn.map((usage) => usage.eventId)
      : currentList.eventIds;
    setPurchasePlace(eventIds, productId, place);
  };
  
  const statusAmount = (item: CombinedShoppingList["items"][number], field: "bought" | "inStock") => {
    const amount = field === "bought" ? item.boughtAmount : item.inStockAmount;
    return amount ?? (item[field] ? item.amount : 0);
  };
  const remainingAmount = (item: CombinedShoppingList["items"][number]) =>
    Math.max(0, item.amount - statusAmount(item, "bought") - statusAmount(item, "inStock"));
  const remainingCost = (item: CombinedShoppingList["items"][number]) => {
    const product = state.products.find((entry) => entry.id === item.productId) ?? item.customProduct;
    return product
      ? ingredientCost({ productId: product.id, amount: remainingAmount(item) }, [product, ...state.products])
      : 0;
  };
  const total = currentList.items.reduce((sum, item) => sum + remainingCost(item), 0);
  const boughtCount = currentList.items.filter((item) => statusAmount(item, "bought") >= item.amount).length;
  const inStockCount = currentList.items.filter((item) => statusAmount(item, "inStock") >= item.amount).length;
  const getProduct = (item: CombinedShoppingList["items"][number]) =>
    state.products.find((product) => product.id === item.productId) ?? item.customProduct;
  const groupOptions = sortMode === "category"
    ? [...new Set(currentList.items.flatMap((item) => {
        const product = getProduct(item);
        return product ? [product.category] : [];
      }))].sort((a, b) => compareProductCategories(a, b, state.productCategories))
    : [...new Set(currentList.items.map((item) => item.purchasePlace?.trim() ?? ""))].sort(comparePurchasePlaces);
  const orderedItems = [...currentList.items].sort((a, b) => {
    const productA = getProduct(a);
    const productB = getProduct(b);
    const groupA = sortMode === "category" ? productA?.category ?? "" : a.purchasePlace?.trim() ?? "";
    const groupB = sortMode === "category" ? productB?.category ?? "" : b.purchasePlace?.trim() ?? "";
    const byGroup = sortMode === "category"
      ? compareProductCategories(groupA, groupB, state.productCategories)
      : comparePurchasePlaces(groupA, groupB);
    if (byGroup !== 0) return byGroup;
    const doneA = remainingAmount(a) <= 0;
    const doneB = remainingAmount(b) <= 0;
    if (doneA !== doneB) return Number(doneA) - Number(doneB);
    return (productA?.name ?? "").localeCompare(productB?.name ?? "", "ru");
  });
  const visibleItems = orderedItems.filter((item) => {
    if (groupFilter === "all") return true;
    const product = getProduct(item);
    const group = sortMode === "category" ? product?.category ?? "" : item.purchasePlace?.trim() ?? "";
    return groupFilter === (group || "__no_place__");
  });
  const exportToExcel = async () => {
    try {
      const XLSX = await import("xlsx");
      const rows = orderedItems.flatMap((item) => {
        const product = state.products.find((entry) => entry.id === item.productId) ?? item.customProduct;
        if (!product) return [];
        const status = `Куплено: ${amountLabel(statusAmount(item, "bought"), product.unit)}; на складе: ${amountLabel(statusAmount(item, "inStock"), product.unit)}; к закупке: ${amountLabel(remainingAmount(item), product.unit)}`;
        const usedIn = item.usedIn.map((usage) =>
          `${usage.eventName}: ${usage.dishes.map((dish) => dish.recipeName).join(", ")}`,
        ).join("; ");
        return [[
          product.name,
          product.category,
          isWeighed(product.unit) ? amountLabel(item.amount, product.unit) : shoppingPieceAmountLabel(product, item.amount, item.requiredAmount ?? item.amount),
          `${fmtMoney(product.price)}/${product.unit}`,
          fmtMoney(remainingCost(item)),
          item.purchasePlace ?? "",
          status,
          usedIn,
        ]];
      });
      const worksheet = XLSX.utils.aoa_to_sheet([
        [currentList.name],
        [`Объединено мероприятий: ${currentList.eventIds.length}`],
        [],
        ["Продукт", "Категория", "Количество", "Цена за единицу", "Стоимость", "Место покупки", "Статус", "Мероприятие и блюда"],
        ...rows,
        [],
        ["", "", "", "Итого:", fmtMoney(total), "", "", ""],
      ]);
      worksheet["!cols"] = [
        { wch: 28 }, { wch: 20 }, { wch: 18 }, { wch: 18 }, { wch: 16 }, { wch: 24 }, { wch: 16 }, { wch: 60 },
      ];
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Общий список");
      XLSX.writeFile(workbook, `${currentList.name.replace(/[\\/:*?"<>|]/g, "-")}.xlsx`);
    } catch (error) {
      console.error("Не удалось экспортировать общий список закупок в Excel.", error);
      toast("Не удалось сохранить файл Excel", "del");
    }
  };
  
  return (
    <div className="print-host print-list-host fixed inset-0 z-[80] flex items-center justify-center bg-[#04100c]/97 backdrop-blur-md">
      <div className="print-list-modal w-full max-w-[900px] max-h-[90vh] overflow-y-auto rounded-[16px] border border-line bg-pine-900 shadow-2xl print:max-h-none print:max-w-none print:overflow-visible print:rounded-none print:border-0 print:bg-white print:shadow-none">
        <div className="no-print sticky top-0 z-10 flex items-center justify-between border-b border-line bg-pine-900 px-6 py-4">
          <div>
            <h2 className="font-display text-[18px] text-cream">{currentList.name}</h2>
            <p className="mt-1 text-[12px] text-sage">
              {currentList.eventIds.length} {plural(currentList.eventIds.length, ["мероприятие", "мероприятия", "мероприятий"])} · {currentList.items.length} позиций
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => void exportToExcel()} className="tap flex items-center gap-1.5 rounded-[10px] border border-line px-3 py-2 text-[11px] font-semibold text-sage hover:text-mint">
              <IcDownload size={14} /> <span className="hidden sm:inline">Сохранить в Excel</span>
            </button>
            <button onClick={() => window.print()} className="tap flex items-center gap-1.5 rounded-[10px] bg-saffron px-3 py-2 text-[11px] font-semibold text-pine-950 hover:brightness-110">
              <IcPrinter size={14} /> <span className="hidden sm:inline">Сохранить в PDF</span>
            </button>
            <button onClick={onClose} aria-label="Закрыть" className="tap grid h-9 w-9 place-items-center rounded-full border border-line text-sage hover:text-cream">
              <IcX size={16} />
            </button>
          </div>
        </div>
        <div className="no-print p-6">
          <div className="mb-4 grid grid-cols-3 gap-3">
            <div className="rounded-[12px] border border-line bg-pine-800 p-3">
              <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-sage">Всего</p>
              <p className="mt-1 font-display text-[20px] text-cream">{currentList.items.length}</p>
            </div>
            <div className="rounded-[12px] border border-mint/30 bg-mint/5 p-3">
              <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-mint">Куплено</p>
              <p className="mt-1 font-display text-[20px] text-mint">{boughtCount}</p>
            </div>
            <div className="rounded-[12px] border border-glacier/30 bg-glacier/5 p-3">
              <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-glacier">На складе</p>
              <p className="mt-1 font-display text-[20px] text-glacier">{inStockCount}</p>
            </div>
          </div>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px] text-sage">Итого к закупке: <span className="font-display font-bold text-saffron">{fmtMoney(total)}</span></p>
            <div className="flex flex-wrap items-center gap-2">
              <Segmented options={[{ value: "category", label: "По категориям" }, { value: "place", label: "По месту покупки" }]} value={sortMode} onChange={(mode) => { setSortMode(mode); setGroupFilter("all"); }} />
              <select aria-label={sortMode === "category" ? "Фильтр по категории" : "Фильтр по месту покупки"} value={groupFilter} onChange={(event) => setGroupFilter(event.target.value)} className={inputCls + " !w-auto max-w-[190px] py-1.5 text-[11px]"}>
                <option value="all">{sortMode === "category" ? "Все категории" : "Все места покупки"}</option>
                {groupOptions.map((option) => (
                  <option key={option || "__no_place__"} value={option || "__no_place__"}>
                    {option || "Место не указано"}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {(() => {
            const groups = new Map<string, typeof currentList.items>();
            for (const item of visibleItems) {
              const product = getProduct(item);
              if (!product) continue;
              const place = item.purchasePlace?.trim();
              const key = sortMode === "category" ? product.category : place ?? "";
              const group = groups.get(key);
              if (group) group.push(item);
              else groups.set(key, [item]);
            }
            const sortedGroups = Array.from(groups.keys()).sort((a, b) => sortMode === "category"
              ? compareProductCategories(a, b, state.productCategories)
              : comparePurchasePlaces(a, b));
            return sortedGroups.map((groupName) => {
              const items = groups.get(groupName)!;
              const categoryTotal = items.reduce((sum, item) => sum + remainingCost(item), 0);
              return (
                <div key={groupName} className="mt-5">
                  <div className="mb-2 flex items-center gap-2 border-b border-line pb-1">
                    <span className="text-[12px] font-bold uppercase tracking-[0.1em] text-mint">{groupName || "Место не указано"}</span>
                    <span className="text-[11px] text-sage">· {items.length} поз.</span>
                    <span className="h-px grow bg-line" />
                    <span className="text-[11px] text-sage">{fmtMoney(categoryTotal)}</span>
                  </div>
                  <div className="space-y-2">
                    {items.map((item) => {
                      const product = state.products.find((p) => p.id === item.productId) ?? item.customProduct;
                      if (!product) return null;
                      return (
                        <div key={item.productId} className={`flex flex-wrap items-center gap-2.5 rounded-[12px] border px-3 py-2.5 ${remainingAmount(item) <= 0 ? "border-mint/25 bg-mint/5 opacity-80" : "border-line bg-pine-800"}`}>
                          <div className="min-w-0 grow">
                            <p className={`text-[13px] font-semibold ${remainingAmount(item) <= 0 ? "text-sage" : "text-cream"}`}>{product.name}</p>
                            <p className="text-[10.5px] text-sage">
                              Нужно {isWeighed(product.unit) ? amountLabel(item.amount, product.unit) : shoppingPieceAmountLabel(product, item.amount, item.requiredAmount ?? item.amount)} · к закупке {fmtMoney(remainingCost(item))}
                            </p>
                            <p className="text-[10px] text-sage">
                              Куплено: {amountLabel(statusAmount(item, "bought"), product.unit)}
                              {" · "}На складе: {amountLabel(statusAmount(item, "inStock"), product.unit)}
                              {" · "}Осталось: {amountLabel(remainingAmount(item), product.unit)}
                            </p>
                            {item.usedIn.length > 0 && (
                              <div className="mt-1 text-[9px] text-sage">
                                {item.usedIn.map((u, i) => (
                                  <div key={i}>
                                    <span className="font-semibold text-cream">{u.eventName}</span>
                                    {u.dishes.map((d, j) => {
                                      const amountStr = isWeighed(product.unit) ? amountLabel(d.amount, product.unit) : pieceAmountLabel(product, d.amount);
                                      return (
                                        <span key={j}>
                                          {j === 0 ? ": " : ", "}
                                          <span>{d.recipeName} — {amountStr}</span>
                                        </span>
                                      );
                                    })}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                          <input
                            aria-label={`Где купить: ${product.name}`}
                            value={item.purchasePlace ?? ""}
                            onChange={(event) => updatePlace(item.productId, event.target.value)}
                            placeholder="Где купить?"
                            className={inputCls + " min-w-0 basis-full w-4/5 max-w-[320px] flex-none py-1.5 text-[11px] sm:basis-auto sm:w-48 sm:text-[12px]"}
                          />
                          <div className="grid w-full grid-cols-2 gap-2">
                            <ShoppingAmountInput label="Куплено" product={product} value={statusAmount(item, "bought")} max={Math.max(0, item.amount - statusAmount(item, "inStock"))} onChange={(amount) => setCombinedShoppingAmount(currentList.id, item.productId, "bought", amount)} />
                            <ShoppingAmountInput label="На складе" product={product} value={statusAmount(item, "inStock")} max={Math.max(0, item.amount - statusAmount(item, "bought"))} onChange={(amount) => setCombinedShoppingAmount(currentList.id, item.productId, "inStock", amount)} />
                            <ShoppingStatusActions
                              requiredAmount={item.amount}
                              boughtAmount={statusAmount(item, "bought")}
                              inStockAmount={statusAmount(item, "inStock")}
                              onChange={(field, amount) => setCombinedShoppingAmount(currentList.id, item.productId, field, amount)}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            });
          })()}
        </div>
        <div id="print-root" className="print-list-content hidden print:block px-8 py-8" style={{ background: "#fefdfb", color: "#2d2420" }}>
          <h1 className="font-display text-[22px]">{currentList.name}</h1>
          <p className="mt-1 text-[11px]">
            Общий список закупок · {currentList.eventIds.length} {plural(currentList.eventIds.length, ["мероприятие", "мероприятия", "мероприятий"])} · {currentList.items.length} позиций
          </p>
          <table className="mt-5 w-full border-collapse text-[10px]">
            <thead>
              <tr style={{ background: "#f5f0e8" }}>
                {["Продукт", "Категория", "Количество", "Цена за единицу", "Стоимость", "Место покупки", "Статус", "Мероприятие и блюда"].map((title) => (
                  <th key={title} className="border-b p-2 text-left font-semibold" style={{ borderColor: "#e0d5c8" }}>{title}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {orderedItems.map((item) => {
                const product = state.products.find((entry) => entry.id === item.productId) ?? item.customProduct;
                if (!product) return null;
                return (
                  <tr key={item.productId}>
                    <td className="border-b p-2" style={{ borderColor: "#e0d5c8" }}>{product.name}</td>
                    <td className="border-b p-2" style={{ borderColor: "#e0d5c8" }}>{product.category}</td>
                    <td className="border-b p-2" style={{ borderColor: "#e0d5c8" }}>
                      {isWeighed(product.unit) ? amountLabel(item.amount, product.unit) : shoppingPieceAmountLabel(product, item.amount, item.requiredAmount ?? item.amount)}
                    </td>
                    <td className="border-b p-2" style={{ borderColor: "#e0d5c8" }}>{fmtMoney(product.price)}/{product.unit}</td>
                    <td className="border-b p-2" style={{ borderColor: "#e0d5c8" }}>{fmtMoney(remainingCost(item))}</td>
                    <td className="border-b p-2" style={{ borderColor: "#e0d5c8" }}>{item.purchasePlace || "—"}</td>
                    <td className="border-b p-2" style={{ borderColor: "#e0d5c8" }}>
                      Куплено: {amountLabel(statusAmount(item, "bought"), product.unit)}; на складе: {amountLabel(statusAmount(item, "inStock"), product.unit)}; осталось: {amountLabel(remainingAmount(item), product.unit)}
                    </td>
                    <td className="border-b p-2" style={{ borderColor: "#e0d5c8" }}>
                      {item.usedIn.length > 0 ? item.usedIn.map((usage) => (
                        <div key={usage.eventId} className="mb-1 last:mb-0">
                          <span className="font-semibold">{usage.eventName}:</span>
                          {" "}
                          {usage.dishes.map((dish) =>
                            `${dish.recipeName} (${isWeighed(product.unit) ? amountLabel(dish.amount, product.unit) : pieceAmountLabel(product, dish.amount)})`,
                          ).join(", ")}
                        </div>
                      )) : "—"}
                    </td>
                  </tr>
                );
              })}
              <tr>
                <td colSpan={4} className="p-2 text-right font-bold">Итого:</td>
                <td className="p-2 font-bold">{fmtMoney(total)}</td>
                <td />
                <td />
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function EventTypesManager({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, saveEventType, moveEventType } = useStore();
  const toast = useToast();
  const [editingName, setEditingName] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [name, setName] = useState("");
  const [guestsPerTable, setGuestsPerTable] = useState("6");
  const [excludedCategories, setExcludedCategories] = useState<string[]>([]);
  const [hiddenInvoiceCategories, setHiddenInvoiceCategories] = useState<string[]>([]);
  const editing = state.eventTypes.find((eventType) => eventType.name === editingName);
  const dishCategories = [...new Set([
    ...state.categories.map((category) => category.name),
    ...state.recipes.map((recipe) => recipe.category),
  ])];

  const startEdit = (eventType?: EventTypeInfo) => {
    setEditingName(eventType?.name ?? null);
    setName(eventType?.name ?? "");
    setGuestsPerTable(String(eventType?.defaultGuestsPerTable ?? 6));
    setExcludedCategories(eventType?.excludedDishCategories ?? []);
    setHiddenInvoiceCategories(eventType?.hiddenInvoiceDishCategories ?? []);
    setEditorOpen(true);
  };
  const save = () => {
    const normalizedName = name.trim();
    const guests = parseInt(guestsPerTable, 10);
    if (!normalizedName || !Number.isFinite(guests) || guests < 1) return;
    if (state.eventTypes.some((eventType) => eventType.name === normalizedName && eventType.name !== editingName)) {
      toast("Тип мероприятия с таким названием уже есть", "del");
      return;
    }
    saveEventType(editingName, {
      name: normalizedName,
      defaultGuestsPerTable: guests,
      excludedDishCategories: excludedCategories,
      hiddenInvoiceDishCategories: hiddenInvoiceCategories,
      menuRecipeIds: editing?.menuRecipeIds ?? [],
    });
    setEditingName(null);
    setEditorOpen(false);
    toast(editing ? "Настройки типа обновлены" : "Тип мероприятия добавлен");
  };
  const closeEditor = () => {
    setEditingName(null);
    setEditorOpen(false);
  };

  return (
    <Modal open={open} onClose={() => { closeEditor(); onClose(); }} title="Типы мероприятий" subtitle="Тип определяет число гостей за столом, состав стоимости и вид клиентского счёта." maxW="max-w-[680px]">
      <div className="space-y-2">
        {state.eventTypes.map((eventType, index) => (
          <div key={eventType.name} className="flex flex-wrap items-center gap-2 rounded-[12px] border border-line bg-pine-800 px-3.5 py-3">
            <div className="min-w-0 grow">
              <p className="text-[13px] font-semibold text-cream">{eventType.name}</p>
              <p className="mt-0.5 text-[10.5px] text-sage">
                {eventType.defaultGuestsPerTable} гостей за столом · исключить из суммы: {eventType.excludedDishCategories.join(", ") || "нет"}
              </p>
              <p className="text-[10.5px] text-sage">
                Скрыть в счёте: {eventType.hiddenInvoiceDishCategories?.join(", ") || "ничего"}
              </p>
            </div>
            <div className="flex shrink-0">
              <button type="button" disabled={index === 0} onClick={() => moveEventType(eventType.name, -1)} aria-label={`Переместить тип ${eventType.name} выше`} className="tap rounded-md px-1.5 py-1 text-[12px] font-semibold text-sage hover:text-saffron disabled:opacity-30">↑</button>
              <button type="button" disabled={index === state.eventTypes.length - 1} onClick={() => moveEventType(eventType.name, 1)} aria-label={`Переместить тип ${eventType.name} ниже`} className="tap rounded-md px-1.5 py-1 text-[12px] font-semibold text-sage hover:text-saffron disabled:opacity-30">↓</button>
            </div>
            <button onClick={() => startEdit(eventType)} className="tap rounded-[9px] border border-line px-3 py-1.5 text-[11px] font-semibold text-sage hover:text-saffron">Настроить</button>
          </div>
        ))}
        <button onClick={() => startEdit()} className="tap flex w-full items-center justify-center gap-2 rounded-[11px] border border-dashed border-pine-500 py-2.5 text-[12px] font-semibold text-sage hover:border-saffron/40 hover:text-saffron"><IcPlus size={14} /> Добавить тип мероприятия</button>
      </div>
      {editorOpen && (
        <div className="mt-4 rounded-[12px] border border-saffron/25 bg-pine-850 p-3.5">
          <h3 className="mb-3 font-display text-[14px] text-cream">{editing ? "Настройки типа" : "Новый тип мероприятия"}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Название"><input value={name} onChange={(event) => setName(event.target.value)} className={inputCls} /></Field>
            <Field label="Гостей за столом по умолчанию"><input type="number" min={1} step={1} value={guestsPerTable} onChange={(event) => setGuestsPerTable(event.target.value)} inputMode="numeric" className={inputCls} /></Field>
          </div>
          <fieldset className="mt-3">
            <legend className="mb-2 text-[11px] font-bold uppercase tracking-[0.08em] text-sage">Не включать в стоимость мероприятия</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {dishCategories.map((category) => (
                <label key={`total-${category}`} className="flex cursor-pointer items-center gap-2 rounded-[9px] border border-line px-3 py-2 text-[12px] text-cream">
                  <input type="checkbox" checked={excludedCategories.includes(category)} onChange={(event) => setExcludedCategories((current) => event.target.checked ? [...current, category] : current.filter((item) => item !== category))} className="h-4 w-4 accent-saffron" />
                  {category}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="mt-4">
            <legend className="mb-2 text-[11px] font-bold uppercase tracking-[0.08em] text-sage">Показывать в счёте для клиента</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {dishCategories.map((category) => (
                <label key={`invoice-${category}`} className="flex cursor-pointer items-center gap-2 rounded-[9px] border border-line px-3 py-2 text-[12px] text-cream">
                  <input type="checkbox" checked={!hiddenInvoiceCategories.includes(category)} onChange={(event) => setHiddenInvoiceCategories((current) => event.target.checked ? current.filter((item) => item !== category) : [...current, category])} className="h-4 w-4 accent-saffron" />
                  {category}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="mt-3 flex gap-2">
            <button onClick={closeEditor} className="tap rounded-[10px] border border-line px-4 py-2 text-[11px] font-semibold text-sage">Отмена</button>
            <button onClick={save} disabled={!name.trim() || !Number.isInteger(Number(guestsPerTable)) || Number(guestsPerTable) < 1} className="tap grow rounded-[10px] bg-saffron px-4 py-2 text-[11px] font-bold text-pine-950 disabled:opacity-40">Сохранить</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export function EventSheet({ open, onClose, editing }: { open: boolean; onClose: () => void; editing: EventPlan | null }) {
  const { state, saveEvent } = useStore();
  const toast = useToast();
  const [name, setName] = useState("");
  const [type, setType] = useState<EventType>(state.eventTypes[0]?.name ?? "Торжество");
  const [date, setDate] = useState(todayISO());
  const [guests, setGuests] = useState(20);
  const [guestsPerTable, setGuestsPerTable] = useState(6);
  const [tablesCount, setTablesCount] = useState(4);
  const [sourceEventId, setSourceEventId] = useState("");
  useEffect(() => {
    if (open) {
      const initialType = editing?.type ?? state.eventTypes[0]?.name ?? "Торжество";
      setName(editing?.name ?? ""); setType(initialType);
      setDate(editing?.date ?? todayISO()); setGuests(editing?.guests ?? 20);
      setSourceEventId("");
      const defaultGPT = state.eventTypes.find((eventType) => eventType.name === initialType)?.defaultGuestsPerTable ?? 6;
      setGuestsPerTable(editing?.guestsPerTable ?? defaultGPT);
      setTablesCount(editing?.tablesCount ?? Math.ceil((editing?.guests ?? 20) / defaultGPT));
    }
  }, [open, editing, state.eventTypes]);
  const valid = name.trim().length > 0 && date !== "";
  const save = () => {
    if (!valid) return;
    const sourceEvent = state.events.find((event) => event.id === sourceEventId);
    const baseEvent = editing ?? sourceEvent;
    const dishes = editing?.dishes ?? sourceEvent?.dishes.map((dish) => ({
      ...dish,
      overrides: dish.overrides?.map((row) => ({ ...row })) ?? null,
    })) ?? [];
    const updatedDishes = baseEvent
      ? dishes.map((dish) => {
          const recipe = state.recipes.find((item) => item.id === dish.recipeId);
          if (!recipe) return dish;
          const oldCount = recipe.calculateByTable ? baseEvent.tablesCount : baseEvent.guests;
          const newCount = recipe.calculateByTable ? tablesCount : guests;
          return scaleEventDish(dish, oldCount, newCount);
        })
      : dishes;
    const services = (editing?.services ?? []).map((service) =>
      editing && guests !== editing.guests && isGuestCountUnit(service.unit)
        ? { ...service, quantity: guests }
        : service,
    );
    saveEvent({ id: editing?.id ?? uid(), name: name.trim(), type, date, guests, guestsPerTable, tablesCount, discount: editing?.discount ?? 0, dishes: updatedDishes, additionalShoppingItems: editing?.additionalShoppingItems ?? [], services, clientItems: editing?.clientItems ?? [], bought: editing?.bought ?? [], inStock: editing?.inStock ?? [], purchasePlaces: editing?.purchasePlaces ?? {}, comment: editing?.comment });
    toast(editing ? "Мероприятие обновлено" : "Мероприятие создано"); onClose();
  };
  return (
    <Modal open={open} onClose={onClose} title={editing ? "Мероприятие" : "Новое мероприятие"} subtitle="Тип определяет число гостей за столом и категории блюд, включённые в стоимость" footer={
      <div className="flex items-center gap-3">
        <button onClick={onClose} className="tap shrink-0 rounded-[14px] border border-line px-5 py-3 font-display text-[13px] font-bold text-sage hover:text-cream">Отмена</button>
        <button onClick={save} disabled={!valid} className="tap grow rounded-[14px] bg-saffron py-3 font-display text-[13px] font-bold text-pine-950 disabled:opacity-35">Сохранить</button>
      </div>
    }>
      <div className="space-y-5">
        <Field label="Название"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Например, Свадьба Михаила и Елены" className={inputCls} autoFocus={!editing} /></Field>
        {!editing && <Field label="Создать на основе мероприятия"><select value={sourceEventId} onChange={(event) => setSourceEventId(event.target.value)} className={inputCls}><option value="">Без основы — пустое меню</option>{[...state.events].sort((a, b) => b.date.localeCompare(a.date)).map((event) => <option key={event.id} value={event.id}>{event.date} · {event.name}</option>)}</select><span className="mt-1 block text-[10.5px] text-sage">Будет скопировано только меню с блюдами.</span></Field>}
        <Field label="Тип мероприятия"><select value={type} onChange={(event) => { const selectedType = event.target.value; const guestsPerTableDefault = state.eventTypes.find((eventType) => eventType.name === selectedType)?.defaultGuestsPerTable ?? 6; setType(selectedType); setGuestsPerTable(guestsPerTableDefault); setTablesCount(Math.ceil(guests / guestsPerTableDefault)); }} className={inputCls}>{state.eventTypes.map((eventType) => <option key={eventType.name} value={eventType.name}>{eventType.name}</option>)}</select></Field>
        <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2"><Field label="Дата"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls + " font-display text-[13px]"} /></Field><Field label="Гостей"><StepperInput value={guests} onChange={(v) => { setGuests(v); setTablesCount(Math.ceil(v / guestsPerTable)); }} min={1} placeholder="Кол-во" /></Field></div>
        <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2"><Field label="Гостей за столом"><Stepper value={guestsPerTable} onChange={(v) => { setGuestsPerTable(v); setTablesCount(Math.ceil(guests / v)); }} min={1} /></Field><Field label="Столов"><Stepper value={tablesCount} onChange={setTablesCount} min={1} /></Field></div>
      </div>
    </Modal>
  );
}
