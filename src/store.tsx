import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type {
  AppState,
  CategoryInfo,
  EventMenu,
  EventPlan,
  EventTypeInfo,
  PriceLogEntry,
  Product,
  Recipe,
  Requisites,
  Service,
  Task,
  ProductCategory,
} from "./types";
import { DEFAULT_EVENT_TYPES, PRODUCT_CATEGORIES, isWeighed } from "./types";
import { seedState } from "./data";
import { getRemoteSyncEnabled, getSupabaseClient, loadRemoteSnapshot, saveRemoteSnapshot, SnapshotConflictError } from "./sync";
import type { Session } from "@supabase/supabase-js";
import type { PriceRowInput } from "./utils";
import { buildCombinedShoppingList, buildShopping, ceilPurchaseAmount, getAdditionalShoppingProduct, ingredientCost, round2, shoppingStatusAmount, todayISO, uid } from "./utils";

const KEY = "moe-cafe-v8";
const LEGACY_KEY = "moe-cafe-v7";
const SYNC_BASELINE_KEY = "moe-cafe-v8-synced";
const localUserKey = (userId: string) => `${KEY}-user-${userId}`;
const syncBaselineKey = (userId: string) => `${SYNC_BASELINE_KEY}-${userId}`;
export type SyncStatus = "local" | "connecting" | "synced" | "syncing" | "error";

function readLocalSnapshot(key: string): AppState | null {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return normalize(JSON.parse(raw) as Partial<AppState>);
  } catch (error) {
    console.error(`Не удалось загрузить данные из ${key}.`, error);
  }
  return null;
}

function readSyncBaseline(key = SYNC_BASELINE_KEY): AppState | null {
  return readLocalSnapshot(key);
}

function readLocal(): AppState {
  for (const key of [KEY, LEGACY_KEY]) {
    const snapshot = readLocalSnapshot(key);
    if (snapshot) return snapshot;
  }
  return seedState;
}

function normalize(raw: Partial<AppState>): AppState {
  const base = seedState;
  const products = Array.isArray(raw.products)
    ? raw.products.map((p) => ({
        ...p,
        category: p.category ?? "Прочие",
        processingLossPercent: typeof p.processingLossPercent === "number" && Number.isFinite(p.processingLossPercent)
          ? Math.min(99.99, Math.max(0, p.processingLossPercent))
          : 0,
        netWeight: p.netWeight ?? null,
        packageContent: p.packageContent ?? (p.netWeight ? { amount: p.netWeight, unit: "г" } : null),
      }))
    : base.products;
  const productCategories = [...new Set([
    ...(Array.isArray(raw.productCategories) ? raw.productCategories : PRODUCT_CATEGORIES),
    ...products.map((product) => product.category),
  ])];
  const eventTypes = Array.isArray(raw.eventTypes)
    ? raw.eventTypes.map((eventType) => ({
        ...eventType,
        defaultGuestsPerTable: Math.max(1, eventType.defaultGuestsPerTable || 1),
        excludedDishCategories: Array.isArray(eventType.excludedDishCategories) ? eventType.excludedDishCategories : [],
        hiddenInvoiceDishCategories: Array.isArray(eventType.hiddenInvoiceDishCategories) ? eventType.hiddenInvoiceDishCategories : [],
        menuRecipeIds: Array.isArray(eventType.menuRecipeIds) ? eventType.menuRecipeIds : [],
      }))
    : DEFAULT_EVENT_TYPES.map((eventType) => ({
        ...eventType,
        excludedDishCategories: [...eventType.excludedDishCategories],
        hiddenInvoiceDishCategories: [],
        menuRecipeIds: [],
      }));
  const eventMenus = Array.isArray(raw.eventMenus)
    ? raw.eventMenus.map((menu) => ({
        ...menu,
        recipeIds: Array.isArray(menu.recipeIds) ? menu.recipeIds : [],
      }))
    : eventTypes
        .filter((eventType) => (eventType.menuRecipeIds ?? []).length > 0)
        .map((eventType) => ({ id: `legacy-event-menu:${eventType.name}`, name: eventType.name, recipeIds: [...(eventType.menuRecipeIds ?? [])] }));
  const recipes = Array.isArray(raw.recipes)
    ? raw.recipes.map((r) => ({
        ...r,
        techNote: r.techNote ?? "",
        serving: r.serving ?? "per-person",
        calculateByTable: r.calculateByTable ?? false,
        markupMode: r.markupMode ?? "percent",
        markupValue: r.markupValue ?? (r as { markup?: number }).markup ?? 0,
        hideFromPriceList: r.hideFromPriceList ?? false,
      }))
    : base.recipes;
  const events = Array.isArray(raw.events)
    ? raw.events.map((e) => {
        const defaultGuestsPerTable = eventTypes.find((eventType) => eventType.name === e.type)?.defaultGuestsPerTable
          ?? (e.type === "Торжество" ? 6 : 8);
        return {
          ...e,
          discount: e.discount ?? 0,
          guestsPerTable: e.guestsPerTable ?? defaultGuestsPerTable,
          tablesCount: e.tablesCount ?? Math.ceil((e.guests ?? 0) / defaultGuestsPerTable),
          clientItems: e.clientItems ?? [],
          additionalShoppingItems: e.additionalShoppingItems ?? [],
          bought: e.bought ?? [],
          inStock: e.inStock ?? [],
          boughtAmounts: e.boughtAmounts ?? {},
          inStockAmounts: e.inStockAmounts ?? {},
          purchasePlaces: e.purchasePlaces ?? {},
          comment: e.comment ?? "",
          dishes: (e.dishes ?? []).map((d) => ({ ...d, discount: d.discount ?? 0, comment: d.comment ?? "" })),
        };
      })
    : base.events;
  const shoppingRowsByEvent = new Map(events.map((event) => [
    event.id,
    buildShopping(event, recipes, products, productCategories),
  ]));
  const combinedShoppingLists = Array.isArray(raw.combinedShoppingLists)
    ? raw.combinedShoppingLists.map((list) => ({
        ...list,
        items: (Array.isArray(list.items) ? list.items : []).map((item) => {
          const product = products.find((entry) => entry.id === item.productId) ?? item.customProduct;
          const requiredAmount = item.requiredAmount ?? item.amount;
          if (!product) return { ...item, requiredAmount };
          const amount = isWeighed(product.unit) ? item.amount : ceilPurchaseAmount(item.amount);
          const eventIds = item.usedIn?.length ? item.usedIn.map((usage) => usage.eventId) : list.eventIds;
          const boughtAmount = events.reduce((sum, event) => {
            if (!eventIds.includes(event.id)) return sum;
            const required = shoppingRowsByEvent.get(event.id)
              ?.find((row) => row.product.id === item.productId)?.amount ?? 0;
            return sum + shoppingStatusAmount(event, item.productId, "bought", required);
          }, 0);
          const inStockAmount = events.reduce((sum, event) => {
            if (!eventIds.includes(event.id)) return sum;
            const required = shoppingRowsByEvent.get(event.id)
              ?.find((row) => row.product.id === item.productId)?.amount ?? 0;
            return sum + shoppingStatusAmount(event, item.productId, "inStock", required);
          }, 0);
          const resolvedBought = item.boughtAmount ?? (boughtAmount === 0 && item.bought ? amount : boughtAmount);
          const resolvedInStock = item.inStockAmount ?? (inStockAmount === 0 && item.inStock ? amount : inStockAmount);
          return {
            ...item,
            amount,
            requiredAmount,
            cost: ingredientCost({ productId: item.productId, amount }, [product, ...products]),
            boughtAmount: Math.min(amount, resolvedBought),
            inStockAmount: Math.min(amount, resolvedInStock),
            bought: resolvedBought >= amount,
            inStock: resolvedInStock >= amount,
          };
        }),
      }))
    : [];
  return {
    products,
    productCategories,
    categories: Array.isArray(raw.categories) ? raw.categories : base.categories,
    eventTypes,
    eventMenus,
    recipes,
    priceLog: Array.isArray(raw.priceLog) ? raw.priceLog : [],
    services: Array.isArray(raw.services) ? raw.services : base.services,
    events,
    tasks: Array.isArray(raw.tasks) ? raw.tasks : base.tasks,
    combinedShoppingLists,
    requisites: { ...base.requisites, ...(raw.requisites ?? {}) },
  };
}

function updateEventShoppingAmount(
  event: EventPlan,
  product: Product,
  field: "bought" | "inStock",
  requestedAmount: number,
  limit: number,
  otherAmount: number,
): EventPlan {
  const maxAmount = Math.max(0, limit - otherAmount);
  const amount = isWeighed(product.unit)
    ? round2(Math.min(maxAmount, Math.max(0, requestedAmount)))
    : Math.floor(Math.min(maxAmount, Math.max(0, requestedAmount)));
  const amountsKey = field === "bought" ? "boughtAmounts" : "inStockAmounts";
  const amounts = { ...(event[amountsKey] ?? {}) };
  if (amount > 0) amounts[product.id] = amount;
  else delete amounts[product.id];
  const legacyValues = (event[field] ?? []).filter((id) => id !== product.id);
  return {
    ...event,
    [amountsKey]: amounts,
    [field]: legacyValues,
  };
}

function refreshCombinedShoppingStatuses(
  lists: AppState["combinedShoppingLists"],
  events: EventPlan[],
  recipes: Recipe[],
  products: Product[],
  categories: string[],
  productId: string,
): AppState["combinedShoppingLists"] {
  return lists.map((list) => ({
    ...list,
    items: list.items.map((item) => {
      if (item.productId !== productId) return item;
      const eventIds = item.usedIn.length > 0 ? item.usedIn.map((usage) => usage.eventId) : list.eventIds;
      const amounts = events
        .filter((event) => eventIds.includes(event.id))
        .map((event) => {
          const row = buildShopping(event, recipes, products, categories)
            .find((entry) => entry.product.id === productId);
          if (!row) return { bought: 0, inStock: 0 };
          return {
            bought: shoppingStatusAmount(event, productId, "bought", row.amount),
            inStock: shoppingStatusAmount(event, productId, "inStock", row.amount),
          };
        });
      const boughtAmount = Math.min(item.amount, amounts.reduce((sum, entry) => sum + entry.bought, 0));
      const inStockAmount = Math.min(item.amount, amounts.reduce((sum, entry) => sum + entry.inStock, 0));
      return {
        ...item,
        boughtAmount,
        inStockAmount,
        bought: item.amount > 0 && boughtAmount >= item.amount,
        inStock: item.amount > 0 && inStockAmount >= item.amount,
      };
    }),
  }));
}

function snapshotsEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function mergeArrayItemKey(value: unknown): string | null {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? null;
  const record = value as Record<string, unknown>;
  for (const field of ["id", "productId", "recipeId", "eventId", "recipeName", "name"]) {
    const key = record[field];
    if (typeof key === "string" || typeof key === "number") return `${field}:${key}`;
  }
  return null;
}

// Merge independent edits; when both sides changed the same value, prefer local.
function mergeConcurrentValue(base: unknown, local: unknown, remote: unknown): unknown {
  if (snapshotsEqual(local, base)) return remote;
  if (snapshotsEqual(remote, base)) return local;
  if (snapshotsEqual(local, remote)) return local;

  if (Array.isArray(base) && Array.isArray(local) && Array.isArray(remote)) {
    const entries = new Map<string, { base?: unknown; local?: unknown; remote?: unknown }>();
    const addEntries = (values: unknown[], source: "base" | "local" | "remote") => {
      values.forEach((value) => {
        const key = mergeArrayItemKey(value);
        if (key === null) throw new Error("Не удалось объединить запись без идентификатора.");
        const entry = entries.get(key) ?? {};
        if (entry[source] !== undefined) {
          throw new Error(`Не удалось объединить повторяющийся идентификатор "${key}".`);
        }
        entry[source] = value;
        entries.set(key, entry);
      });
    };
    addEntries(base, "base");
    addEntries(local, "local");
    addEntries(remote, "remote");

    const orderedKeys = [
      ...remote.map(mergeArrayItemKey),
      ...local.map(mergeArrayItemKey),
      ...base.map(mergeArrayItemKey),
    ].filter((key): key is string => key !== null);
    const merged: unknown[] = [];
    for (const key of new Set(orderedKeys)) {
      const entry = entries.get(key);
      if (!entry) continue;
      const value = mergeConcurrentValue(entry.base, entry.local, entry.remote);
      if (value !== undefined) merged.push(value);
    }
    return merged;
  }

  if (
    base !== null && typeof base === "object" && !Array.isArray(base) &&
    local !== null && typeof local === "object" && !Array.isArray(local) &&
    remote !== null && typeof remote === "object" && !Array.isArray(remote)
  ) {
    const baseRecord = base as Record<string, unknown>;
    const localRecord = local as Record<string, unknown>;
    const remoteRecord = remote as Record<string, unknown>;
    const merged: Record<string, unknown> = {};
    for (const key of new Set([
      ...Object.keys(baseRecord),
      ...Object.keys(localRecord),
      ...Object.keys(remoteRecord),
    ])) {
      const value = mergeConcurrentValue(baseRecord[key], localRecord[key], remoteRecord[key]);
      if (value !== undefined) merged[key] = value;
    }
    return merged;
  }

  return local;
}

function mergeConcurrentState(base: AppState, local: AppState, remote: AppState): AppState {
  return normalize(mergeConcurrentValue(base, local, remote) as Partial<AppState>);
}

import type { CombinedShoppingList } from "./types";

interface StoreApi {
  state: AppState;
  syncStatus: SyncStatus;
  lastSyncedAt: string | null;
  syncError: string | null;
  authUser: Session["user"] | null;
  authReady: boolean;
  authBusy: boolean;
  authAvailable: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<boolean>;
  signOut: () => Promise<void>;
  retrySync: () => void;
  saveProduct: (p: Product) => void;
  deleteProduct: (id: string) => void;
  importProducts: (rows: PriceRowInput[]) => { added: number; updated: number };
  saveProductCategory: (oldName: ProductCategory | null, newName: ProductCategory) => void;
  deleteProductCategory: (name: ProductCategory) => void;
  moveProductCategory: (name: ProductCategory, direction: -1 | 1) => void;
  saveCategory: (c: CategoryInfo) => void;
  deleteCategory: (id: string) => void;
  moveCategory: (id: string, direction: -1 | 1) => void;
  saveEventType: (previousName: string | null, eventType: EventTypeInfo) => void;
  saveEventMenu: (menu: EventMenu) => boolean;
  deleteEventMenu: (id: string) => void;
  moveEventType: (name: string, direction: -1 | 1) => void;
  saveRecipe: (r: Recipe) => void;
  deleteRecipe: (id: string) => void;
  saveService: (s: Service) => void;
  deleteService: (id: string) => void;
  saveEvent: (e: EventPlan) => void;
  deleteEvent: (id: string) => void;
  saveTask: (t: Task) => void;
  deleteTask: (id: string) => void;
  toggleTask: (id: string) => void;
  saveCombinedShoppingList: (list: CombinedShoppingList) => void;
  deleteCombinedShoppingList: (id: string) => void;
  setShoppingAmount: (eventIds: string[], productId: string, field: "bought" | "inStock", amount: number) => void;
  setCombinedShoppingAmount: (listId: string, productId: string, field: "bought" | "inStock", amount: number) => void;
  setPurchasePlace: (eventIds: string[], productId: string, place: string) => void;
  saveRequisites: (r: Requisites) => void;
  usageInRecipes: (productId: string) => number;
  usageInEvents: (recipeId: string) => number;
}

const Ctx = createContext<StoreApi | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(() => readLocal());
  const [authSession, setAuthSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(!getRemoteSyncEnabled());
  const [authBusy, setAuthBusy] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() =>
    getRemoteSyncEnabled() ? "connecting" : "local",
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const latestState = useRef(state);
  const activeAuthUserId = authSession?.user.id ?? null;
  const activeStorageKey = useRef(KEY);
  const initialSyncBaseline = useRef<AppState | null>(null);
  const hasAccountLocalSnapshot = useRef(false);
  const preparedAuthUserId = useRef<string | null>(null);
  const lastSyncedState = useRef<string | null>(null);
  const lastRemoteUpdatedAt = useRef(0);
  const syncInitialized = useRef(!getRemoteSyncEnabled());
  const syncNow = useRef<(() => Promise<void>) | null>(null);
  const saveTimer = useRef<number | null>(null);
  latestState.current = state;

  const recordSyncedSnapshot = (snapshot: string, expectedCurrentSnapshot: string) => {
    lastSyncedState.current = snapshot;
    hasAccountLocalSnapshot.current = true;
    try {
      if (JSON.stringify(latestState.current) === expectedCurrentSnapshot) {
        localStorage.setItem(activeStorageKey.current, snapshot);
      }
      if (activeAuthUserId) localStorage.setItem(syncBaselineKey(activeAuthUserId), snapshot);
    } catch (error) {
      console.error("Не удалось сохранить последнюю синхронизированную копию.", error);
      window.dispatchEvent(new CustomEvent("moe-cafe-storage-error"));
    }
  };

  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) {
      setAuthReady(true);
      return;
    }
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      const nextUserId = session?.user.id ?? null;
      if (nextUserId !== preparedAuthUserId.current) setAuthReady(false);
      setAuthSession(session);
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (preparedAuthUserId.current === activeAuthUserId && authReady) return;
    preparedAuthUserId.current = activeAuthUserId;

    if (activeAuthUserId) {
      const accountState = readLocalSnapshot(localUserKey(activeAuthUserId));
      activeStorageKey.current = localUserKey(activeAuthUserId);
      syncInitialized.current = false;
      const baseline = readSyncBaseline(syncBaselineKey(activeAuthUserId));
      initialSyncBaseline.current = baseline;
      hasAccountLocalSnapshot.current = accountState !== null && baseline !== null;
      if (accountState) setState(accountState);
      else setState(readLocal());
      setLastSyncedAt(null);
      setSyncError(null);
    } else {
      activeStorageKey.current = KEY;
      initialSyncBaseline.current = readSyncBaseline();
      hasAccountLocalSnapshot.current = false;
      setState(readLocal());
      setLastSyncedAt(null);
      setSyncError(null);
      setSyncStatus("local");
    }
    setAuthReady(true);
  }, [activeAuthUserId, authReady]);

  useEffect(() => {
    if (!authReady) {
      syncNow.current = null;
      return;
    }
    if (!activeAuthUserId || !getRemoteSyncEnabled()) {
      syncInitialized.current = true;
      syncNow.current = null;
      if (!activeAuthUserId) setSyncStatus("local");
      return;
    }

    lastSyncedState.current = null;
    lastRemoteUpdatedAt.current = 0;
    syncInitialized.current = false;
    let cancelled = false;
    let syncInProgress = false;
    let syncRequested = false;

    const synchronize = async () => {
      if (cancelled) return;
      if (syncInProgress) {
        syncRequested = true;
        return;
      }
      syncInProgress = true;
      if (!syncInitialized.current) setSyncStatus("connecting");

      try {
        const remote = await loadRemoteSnapshot(activeAuthUserId);
        if (cancelled) return;

        const current = latestState.current;
        const currentSnapshot = JSON.stringify(current);

        if (!syncInitialized.current) {
          if (remote) {
            const remoteUpdatedAt = Date.parse(remote.updatedAt);
            if (Number.isNaN(remoteUpdatedAt)) {
              throw new Error("Supabase вернул некорректное время обновления.");
            }

            const remoteState = normalize(remote.state);
            const remoteSnapshot = JSON.stringify(remoteState);
            const baseline = initialSyncBaseline.current;
            const localHasUnsyncedChanges = hasAccountLocalSnapshot.current && (
              baseline ? !snapshotsEqual(current, baseline) : !snapshotsEqual(current, remoteState)
            );

            if (localHasUnsyncedChanges) {
              const mergedState = mergeConcurrentState(baseline ?? remoteState, current, remoteState);
              const mergedSnapshot = JSON.stringify(mergedState);
              if (mergedSnapshot !== remoteSnapshot) {
                setSyncStatus("syncing");
                const savedAt = await saveRemoteSnapshot(activeAuthUserId, mergedState, remote.updatedAt);
                if (cancelled) return;
                lastRemoteUpdatedAt.current = Date.parse(savedAt);
                recordSyncedSnapshot(mergedSnapshot, currentSnapshot);
                setLastSyncedAt(savedAt);
              } else {
                lastRemoteUpdatedAt.current = remoteUpdatedAt;
                recordSyncedSnapshot(mergedSnapshot, currentSnapshot);
                setLastSyncedAt(remote.updatedAt);
              }
              setState((value) => snapshotsEqual(value, current)
                ? mergedState
                : mergeConcurrentState(current, value, mergedState));
            } else {
              lastRemoteUpdatedAt.current = remoteUpdatedAt;
              recordSyncedSnapshot(remoteSnapshot, currentSnapshot);
              setLastSyncedAt(remote.updatedAt);
              setState((value) => {
                const valueSnapshot = JSON.stringify(value);
                if (valueSnapshot !== currentSnapshot && valueSnapshot !== remoteSnapshot) {
                  return mergeConcurrentState(current, value, remoteState);
                }
                return valueSnapshot === remoteSnapshot ? value : remoteState;
              });
            }
          } else {
            setSyncStatus("syncing");
            const savedAt = await saveRemoteSnapshot(activeAuthUserId, current, null);
            if (cancelled) return;
            lastRemoteUpdatedAt.current = Date.parse(savedAt);
            recordSyncedSnapshot(currentSnapshot, currentSnapshot);
            setLastSyncedAt(savedAt);
          }

          syncInitialized.current = true;
          setSyncError(null);
          setSyncStatus("synced");
          return;
        }

        const isLocallyDirty = currentSnapshot !== lastSyncedState.current;
        const remoteUpdatedAt = remote ? Date.parse(remote.updatedAt) : 0;
        if (remote && Number.isNaN(remoteUpdatedAt)) {
          throw new Error("Supabase вернул некорректное время обновления.");
        }

        const remoteState = remote ? normalize(remote.state) : null;
        const remoteSnapshot = remoteState ? JSON.stringify(remoteState) : null;
        const remoteChanged = remoteSnapshot !== null && remoteSnapshot !== lastSyncedState.current;

        if (remote && remoteState && remoteSnapshot !== null && (remoteUpdatedAt > lastRemoteUpdatedAt.current || remoteChanged)) {
          if (isLocallyDirty) {
            const baseState = lastSyncedState.current
              ? normalize(JSON.parse(lastSyncedState.current) as Partial<AppState>)
              : (initialSyncBaseline.current ?? remoteState);
            const mergedState = mergeConcurrentState(baseState, current, remoteState);
            const mergedSnapshot = JSON.stringify(mergedState);
            if (mergedSnapshot !== remoteSnapshot) {
              setSyncStatus("syncing");
              const savedAt = await saveRemoteSnapshot(activeAuthUserId, mergedState, remote.updatedAt);
              if (cancelled) return;
              lastRemoteUpdatedAt.current = Date.parse(savedAt);
              recordSyncedSnapshot(mergedSnapshot, currentSnapshot);
              setLastSyncedAt(savedAt);
            } else {
              lastRemoteUpdatedAt.current = remoteUpdatedAt;
              recordSyncedSnapshot(mergedSnapshot, currentSnapshot);
              setLastSyncedAt(remote.updatedAt);
            }
            setState((value) => snapshotsEqual(value, current)
              ? mergedState
              : mergeConcurrentState(current, value, mergedState));
          } else {
            lastRemoteUpdatedAt.current = remoteUpdatedAt;
            const previousSnapshot = lastSyncedState.current;
            recordSyncedSnapshot(remoteSnapshot, currentSnapshot);
            setLastSyncedAt(remote.updatedAt);
            setState((value) => {
              const valueSnapshot = JSON.stringify(value);
              if (valueSnapshot !== previousSnapshot && valueSnapshot !== remoteSnapshot) {
                return mergeConcurrentState(current, value, remoteState);
              }
              return valueSnapshot === remoteSnapshot ? value : remoteState;
            });
          }
        } else if (!remote || isLocallyDirty) {
          setSyncStatus("syncing");
          const savedAt = await saveRemoteSnapshot(activeAuthUserId, current, remote?.updatedAt ?? null);
          if (cancelled) return;
          lastRemoteUpdatedAt.current = Date.parse(savedAt);
          recordSyncedSnapshot(currentSnapshot, currentSnapshot);
          setLastSyncedAt(savedAt);
        } else {
          lastRemoteUpdatedAt.current = Math.max(lastRemoteUpdatedAt.current, remoteUpdatedAt);
          setLastSyncedAt(remote?.updatedAt ?? null);
        }

        setSyncError(null);
        setSyncStatus("synced");
      } catch (error) {
        if (error instanceof SnapshotConflictError) {
          setSyncError(null);
          setSyncStatus("syncing");
          syncRequested = true;
        } else {
          console.error("Ошибка синхронизации с Supabase.", error);
          setSyncError(error instanceof Error ? error.message : "Не удалось связаться с Supabase.");
          setSyncStatus("error");
        }
      } finally {
        syncInProgress = false;
        if (!cancelled && syncRequested) {
          syncRequested = false;
          window.setTimeout(() => void synchronize(), 0);
        }
      }
    };

    syncNow.current = synchronize;
    setSyncStatus("connecting");
    void synchronize();
    const interval = window.setInterval(() => void synchronize(), 3000);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void synchronize();
    };
    const onPageShow = () => void synchronize();
    window.addEventListener("online", synchronize);
    window.addEventListener("focus", synchronize);
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      cancelled = true;
      syncNow.current = null;
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
      window.clearInterval(interval);
      window.removeEventListener("online", synchronize);
      window.removeEventListener("focus", synchronize);
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [activeAuthUserId, authReady]);

  useEffect(() => {
    if (!authReady) return;
    const snapshot = JSON.stringify(state);
    try {
      localStorage.setItem(activeStorageKey.current, snapshot);
    } catch (error) {
      console.error("Не удалось сохранить данные приложения.", error);
      window.dispatchEvent(new CustomEvent("moe-cafe-storage-error"));
    }

    if (!activeAuthUserId || !getRemoteSyncEnabled() || !syncInitialized.current) return;
    if (snapshot === lastSyncedState.current) return;

    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => void syncNow.current?.(), 500);
  }, [state, activeAuthUserId, authReady]);

  const signIn = async (email: string, password: string) => {
    const client = getSupabaseClient();
    if (!client) throw new Error("Авторизация не настроена: отсутствуют параметры Supabase.");
    setAuthBusy(true);
    try {
      const { error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
    } finally {
      setAuthBusy(false);
    }
  };

  const signUp = async (email: string, password: string) => {
    const client = getSupabaseClient();
    if (!client) throw new Error("Авторизация не настроена: отсутствуют параметры Supabase.");
    setAuthBusy(true);
    try {
      const { data, error } = await client.auth.signUp({ email, password });
      if (error) throw error;
      return data.session === null;
    } finally {
      setAuthBusy(false);
    }
  };

  const signOut = async () => {
    const client = getSupabaseClient();
    if (!client) throw new Error("Авторизация не настроена: отсутствуют параметры Supabase.");
    setAuthBusy(true);
    try {
      const { error } = await client.auth.signOut();
      if (error) throw error;
    } finally {
      setAuthBusy(false);
    }
  };

  const saveProduct = (p: Product) => {
    setState((s) => {
      const today = todayISO();
      const existing = s.products.find((x) => x.id === p.id);
      const next: Product = {
        ...p,
        price: round2(p.price),
        updatedAt: existing && existing.price === round2(p.price) ? existing.updatedAt : today,
      };
      const products = existing
        ? s.products.map((x) => (x.id === p.id ? next : x))
        : [...s.products, next];
      const combinedShoppingLists = s.combinedShoppingLists.map((list) => {
        const events = s.events.filter((event) => list.eventIds.includes(event.id));
        return events.length > 0
          ? buildCombinedShoppingList(list.name, events, s.recipes, products, list, s.productCategories)
          : list;
      });

      let priceLog = s.priceLog;
      if (!existing || existing.price !== next.price) {
        const entry: PriceLogEntry = {
          id: uid(),
          productId: next.id,
          name: next.name,
          oldPrice: existing ? existing.price : null,
          newPrice: next.price,
          date: today,
        };
        priceLog = [entry, ...s.priceLog].slice(0, 300);
      }
      return { ...s, products, priceLog, combinedShoppingLists };
    });
  };

  const deleteProduct = (id: string) => {
    setState((s) => ({
      ...s,
      products: s.products.filter((p) => p.id !== id),
      recipes: s.recipes.map((r) =>
        r.ingredients.some((i) => i.productId === id)
          ? { ...r, ingredients: r.ingredients.filter((i) => i.productId !== id) }
          : r,
      ),
      events: s.events.map((e) => ({
        ...e,
        dishes: e.dishes.map((d) =>
          d.overrides && d.overrides.some((i) => i.productId === id)
            ? { ...d, overrides: d.overrides!.filter((i) => i.productId !== id) }
            : d,
        ),
      })),
    }));
  };

  const importProducts = (rows: PriceRowInput[]): { added: number; updated: number } => {
    let added = 0;
    let updated = 0;
    setState((s) => {
      const today = todayISO();
      const products = [...s.products];
      const productCategories = [...s.productCategories];
      const newLog: PriceLogEntry[] = [];
      const norm = (str: string) => str.trim().toLowerCase().replace(/\s+/g, " ");

      for (const row of rows) {
        const rowCategory = row.category;
        if (rowCategory && !productCategories.some((category) => category.toLocaleLowerCase("ru") === rowCategory.toLocaleLowerCase("ru"))) {
          productCategories.push(rowCategory);
        }
        const idx = products.findIndex((p) => norm(p.name) === norm(row.name));
        if (idx >= 0) {
          const old = products[idx];
          if (old.price !== row.price) {
            newLog.push({ id: uid(), productId: old.id, name: old.name, oldPrice: old.price, newPrice: row.price, date: today });
          }
          const nextCategory = row.category ?? old.category;
          if (old.price !== row.price || old.category !== nextCategory) {
            products[idx] = { ...old, price: row.price, category: nextCategory, updatedAt: today };
            updated++;
          }
        } else {
          const id = uid();
          newLog.push({ id: uid(), productId: id, name: row.name, oldPrice: null, newPrice: row.price, date: today });
          products.push({
            id,
            name: row.name.trim(),
            unit: row.unit,
            price: row.price,
            category: row.category ?? "Прочие",
            netWeight: null,
            updatedAt: today,
          });
          added++;
        }
      }
      return { ...s, products, productCategories, priceLog: [...newLog, ...s.priceLog].slice(0, 300) };
    });
    return { added, updated };
  };

  const saveProductCategory = (oldName: ProductCategory | null, newName: ProductCategory) => {
    const normalized = newName.trim();
    if (!normalized) return;
    setState((s) => {
      const existing = s.productCategories.find((category) =>
        category.toLocaleLowerCase("ru") === normalized.toLocaleLowerCase("ru") &&
        category !== oldName,
      );
      if (existing) return s;
      const categories = oldName
        ? s.productCategories.map((category) => category === oldName ? normalized : category)
        : [...s.productCategories, normalized];
      return {
        ...s,
        productCategories: [...new Set(categories)],
        products: oldName
          ? s.products.map((product) => product.category === oldName ? { ...product, category: normalized } : product)
          : s.products,
      };
    });
  };

  const deleteProductCategory = (name: ProductCategory) => {
    setState((s) => {
      if (s.productCategories.length <= 1) return s;
      const fallback = name === "Прочие"
        ? s.productCategories.find((category) => category !== name)!
        : s.productCategories.includes("Прочие") ? "Прочие" : s.productCategories.find((category) => category !== name)!;
      return {
        ...s,
        productCategories: s.productCategories.filter((category) => category !== name),
        products: s.products.map((product) => product.category === name ? { ...product, category: fallback } : product),
      };
    });
  };

  const moveProductCategory = (name: ProductCategory, direction: -1 | 1) => {
    setState((s) => {
      const categories = [...s.productCategories];
      const index = categories.indexOf(name);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= categories.length) return s;
      [categories[index], categories[target]] = [categories[target], categories[index]];
      return { ...s, productCategories: categories };
    });
  };

  const saveCategory = (c: CategoryInfo) => {
    setState((s) => {
      const previous = s.categories.find((category) => category.id === c.id);
      return {
        ...s,
        categories: previous
          ? s.categories.map((category) => category.id === c.id ? c : category)
          : [...s.categories, c],
        recipes: previous && previous.name !== c.name
          ? s.recipes.map((recipe) => recipe.category === previous.name ? { ...recipe, category: c.name } : recipe)
          : s.recipes,
        eventTypes: previous && previous.name !== c.name
          ? s.eventTypes.map((eventType) => ({
              ...eventType,
              excludedDishCategories: eventType.excludedDishCategories.map((name) => name === previous.name ? c.name : name),
              hiddenInvoiceDishCategories: eventType.hiddenInvoiceDishCategories?.map((name) => name === previous.name ? c.name : name),
            }))
          : s.eventTypes,
      };
    });
  };

  const deleteCategory = (id: string) => {
    setState((s) => {
      const deleted = s.categories.find((category) => category.id === id);
      return {
        ...s,
        categories: s.categories.filter((category) => category.id !== id),
        eventTypes: deleted
          ? s.eventTypes.map((eventType) => ({
              ...eventType,
              excludedDishCategories: eventType.excludedDishCategories.filter((name) => name !== deleted.name),
            }))
          : s.eventTypes,
      };
    });
  };

  const moveCategory = (id: string, direction: -1 | 1) => {
    setState((s) => {
      const categories = [...s.categories];
      const index = categories.findIndex((category) => category.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= categories.length) return s;
      [categories[index], categories[target]] = [categories[target], categories[index]];
      return { ...s, categories };
    });
  };

  const saveEventType = (previousName: string | null, eventType: EventTypeInfo) => {
    const name = eventType.name.trim();
    if (!name) return;
    setState((s) => {
      const duplicate = s.eventTypes.some((item) => item.name === name && item.name !== previousName);
      if (duplicate) return s;
      const nextType = { ...eventType, name };
      return {
        ...s,
        eventTypes: previousName
          ? s.eventTypes.map((item) => item.name === previousName ? nextType : item)
          : [...s.eventTypes, nextType],
        events: previousName && previousName !== name
          ? s.events.map((event) => event.type === previousName ? { ...event, type: name } : event)
          : s.events,
      };
    });
  };

  const saveEventMenu = (menu: EventMenu): boolean => {
    const name = menu.name.trim();
    if (!name) return false;
    const duplicate = state.eventMenus.some((item) => item.name.toLocaleLowerCase("ru") === name.toLocaleLowerCase("ru") && item.id !== menu.id);
    if (duplicate) return false;
    setState((s) => ({
      ...s,
      eventMenus: s.eventMenus.some((item) => item.id === menu.id)
        ? s.eventMenus.map((item) => item.id === menu.id ? { ...menu, name, recipeIds: [...new Set(menu.recipeIds)] } : item)
        : [...s.eventMenus, { ...menu, name, recipeIds: [...new Set(menu.recipeIds)] }],
    }));
    return true;
  };

  const deleteEventMenu = (id: string) => {
    setState((s) => ({ ...s, eventMenus: s.eventMenus.filter((menu) => menu.id !== id) }));
  };

  const moveEventType = (name: string, direction: -1 | 1) => {
    setState((s) => {
      const eventTypes = [...s.eventTypes];
      const index = eventTypes.findIndex((eventType) => eventType.name === name);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= eventTypes.length) return s;
      [eventTypes[index], eventTypes[target]] = [eventTypes[target], eventTypes[index]];
      return { ...s, eventTypes };
    });
  };

  const saveRecipe = (r: Recipe) => {
    setState((s) => {
      const previous = s.recipes.find((recipe) => recipe.id === r.id);
      const calculationUnitChanged = previous
        && Boolean(previous.calculateByTable) !== Boolean(r.calculateByTable);
      return {
        ...s,
        recipes: previous
        ? s.recipes.map((x) => (x.id === r.id ? r : x))
        : [...s.recipes, r],
        events: calculationUnitChanged
          ? s.events.map((event) => {
              const oldCount = previous.calculateByTable ? event.tablesCount : event.guests;
              const newCount = r.calculateByTable ? event.tablesCount : event.guests;
              return {
                ...event,
                dishes: event.dishes.map((dish) => {
                  if (dish.recipeId !== r.id) return dish;
                  const portions = oldCount > 0
                    ? Math.max(1, Math.round(dish.portions * newCount / oldCount))
                    : dish.portions;
                  return { ...dish, portions, quantityBasis: { count: newCount, portions } };
                }),
              };
            })
          : s.events,
      };
    });
  };

  const deleteRecipe = (id: string) => {
    setState((s) => ({
      ...s,
      recipes: s.recipes.filter((r) => r.id !== id),
      eventTypes: s.eventTypes.map((eventType) => ({
        ...eventType,
        menuRecipeIds: (eventType.menuRecipeIds ?? []).filter((recipeId) => recipeId !== id),
      })),
      eventMenus: s.eventMenus.map((menu) => ({
        ...menu,
        recipeIds: menu.recipeIds.filter((recipeId) => recipeId !== id),
      })),
      events: s.events.map((e) => ({
        ...e,
        dishes: e.dishes.filter((d) => d.recipeId !== id),
      })),
    }));
  };

  const saveService = (sv: Service) => {
    setState((s) => ({
      ...s,
      services: s.services.some((x) => x.id === sv.id)
        ? s.services.map((x) => (x.id === sv.id ? sv : x))
        : [...s.services, sv],
    }));
  };

  const deleteService = (id: string) => {
    setState((s) => ({ ...s, services: s.services.filter((x) => x.id !== id) }));
  };

  const saveEvent = (e: EventPlan) => {
    setState((s) => ({
      ...s,
      events: s.events.some((x) => x.id === e.id)
        ? s.events.map((x) => (x.id === e.id ? e : x))
        : [...s.events, e],
    }));
  };

  const deleteEvent = (id: string) => {
    setState((s) => ({
      ...s,
      events: s.events.filter((e) => e.id !== id),
      tasks: s.tasks.map((t) => (t.eventId === id ? { ...t, eventId: null } : t)),
    }));
  };

  const saveTask = (t: Task) => {
    setState((s) => ({
      ...s,
      tasks: s.tasks.some((x) => x.id === t.id)
        ? s.tasks.map((x) => (x.id === t.id ? t : x))
        : [...s.tasks, t],
    }));
  };

  const deleteTask = (id: string) => {
    setState((s) => ({ ...s, tasks: s.tasks.filter((t) => t.id !== id) }));
  };

  const toggleTask = (id: string) => {
    setState((s) => ({
      ...s,
      tasks: s.tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t)),
    }));
  };

  const saveCombinedShoppingList = (list: CombinedShoppingList) => {
    setState((s) => {
      const exists = s.combinedShoppingLists.some((x) => x.id === list.id);
      return {
        ...s,
        combinedShoppingLists: exists
          ? s.combinedShoppingLists.map((x) => (x.id === list.id ? list : x))
          : [...s.combinedShoppingLists, list],
      };
    });
  };

  const deleteCombinedShoppingList = (id: string) => {
    setState((s) => ({
      ...s,
      combinedShoppingLists: s.combinedShoppingLists.filter((l) => l.id !== id),
    }));
  };

  const setShoppingAmount: StoreApi["setShoppingAmount"] = (eventIds, productId, field, amount) => {
    setState((s) => {
      const product = s.products.find((entry) => entry.id === productId)
        ?? s.events.flatMap((event) => event.additionalShoppingItems ?? [])
          .map((item) => getAdditionalShoppingProduct(item, s.products))
          .find((entry) => entry?.id === productId);
      if (!product) return s;
      const affectedEventIds = new Set(eventIds);
      const events = s.events.map((event) => {
        if (!affectedEventIds.has(event.id)) return event;
        const row = buildShopping(event, s.recipes, s.products, s.productCategories)
          .find((entry) => entry.product.id === productId);
        if (!row) return event;
        const otherField = field === "bought" ? "inStock" : "bought";
        const otherAmount = shoppingStatusAmount(event, productId, otherField, row.amount);
        return updateEventShoppingAmount(event, product, field, amount, row.amount, otherAmount);
      });
      return {
        ...s,
        events,
        combinedShoppingLists: refreshCombinedShoppingStatuses(
          s.combinedShoppingLists,
          events,
          s.recipes,
          s.products,
          s.productCategories,
          productId,
        ),
      };
    });
  };

  const setCombinedShoppingAmount: StoreApi["setCombinedShoppingAmount"] = (listId, productId, field, requestedAmount) => {
    setState((s) => {
      const list = s.combinedShoppingLists.find((entry) => entry.id === listId);
      const item = list?.items.find((entry) => entry.productId === productId);
      if (!list || !item) return s;
      const product = s.products.find((entry) => entry.id === productId) ?? item.customProduct;
      if (!product) return s;
      const eventIds = item.usedIn.length > 0 ? item.usedIn.map((usage) => usage.eventId) : list.eventIds;
      const eventRows = eventIds.map((eventId) => {
        const event = s.events.find((entry) => entry.id === eventId);
        const row = event && buildShopping(event, s.recipes, s.products, s.productCategories)
          .find((entry) => entry.product.id === productId);
        return event && row ? { event, limit: row.amount } : null;
      }).filter((entry): entry is { event: EventPlan; limit: number } => entry !== null);
      const otherField = field === "bought" ? "inStock" : "bought";
      const otherAmounts = new Map(eventRows.map(({ event, limit }) => [
        event.id,
        shoppingStatusAmount(event, productId, otherField, limit),
      ]));
      const available = eventRows.reduce((sum, { event, limit }) => sum + Math.max(0, limit - (otherAmounts.get(event.id) ?? 0)), 0);
      const normalizedAmount = isWeighed(product.unit)
        ? round2(Math.min(available, Math.max(0, requestedAmount)))
        : Math.floor(Math.min(available, Math.max(0, requestedAmount)));
      let remaining = normalizedAmount;
      const affectedEventIds = new Set(eventRows.map(({ event }) => event.id));
      const events = s.events.map((event) => {
        if (!affectedEventIds.has(event.id)) return event;
        const row = buildShopping(event, s.recipes, s.products, s.productCategories)
          .find((entry) => entry.product.id === productId);
        if (!row) return event;
        const otherAmount = otherAmounts.get(event.id) ?? 0;
        const allocation = Math.min(Math.max(0, row.amount - otherAmount), remaining);
        remaining = Math.max(0, remaining - allocation);
        return updateEventShoppingAmount(event, product, field, allocation, row.amount, otherAmount);
      });
      return {
        ...s,
        events,
        combinedShoppingLists: refreshCombinedShoppingStatuses(
          s.combinedShoppingLists,
          events,
          s.recipes,
          s.products,
          s.productCategories,
          productId,
        ),
      };
    });
  };

  const setPurchasePlace: StoreApi["setPurchasePlace"] = (eventIds, productId, place) => {
    setState((s) => {
      const affectedEventIds = new Set(eventIds);
      let expanded = true;
      while (expanded) {
        expanded = false;
        for (const list of s.combinedShoppingLists) {
          const item = list.items.find((entry) => entry.productId === productId);
          if (!item) continue;
          const relatedEventIds = item.usedIn.length > 0
            ? item.usedIn.map((usage) => usage.eventId)
            : list.eventIds;
          if (!relatedEventIds.some((eventId) => affectedEventIds.has(eventId))) continue;
          for (const eventId of relatedEventIds) {
            if (!affectedEventIds.has(eventId)) {
              affectedEventIds.add(eventId);
              expanded = true;
            }
          }
        }
      }

      const trimmedPlace = place.trim();
      const events = s.events.map((event) => {
        if (!affectedEventIds.has(event.id)) return event;
        const purchasePlaces = { ...event.purchasePlaces };
        if (trimmedPlace) purchasePlaces[productId] = place;
        else delete purchasePlaces[productId];
        return { ...event, purchasePlaces };
      });
      const combinedShoppingLists = s.combinedShoppingLists.map((list) => {
        const item = list.items.find((entry) => entry.productId === productId);
        if (!item) return list;
        const relatedEventIds = item.usedIn.length > 0
          ? item.usedIn.map((usage) => usage.eventId)
          : list.eventIds;
        if (!relatedEventIds.some((eventId) => affectedEventIds.has(eventId))) return list;
        return {
          ...list,
          items: list.items.map((entry) =>
            entry.productId === productId ? { ...entry, purchasePlace: place } : entry,
          ),
          updatedAt: todayISO(),
        };
      });
      return { ...s, events, combinedShoppingLists };
    });
  };

  const saveRequisites = (r: Requisites) => {
    setState((s) => ({ ...s, requisites: r }));
  };

  const retrySync = () => {
    void syncNow.current?.();
  };

  const usageInRecipes = (productId: string) =>
    state.recipes.filter((r) => r.ingredients.some((i) => i.productId === productId)).length;

  const usageInEvents = (recipeId: string) =>
    state.events.filter((e) => e.dishes.some((d) => d.recipeId === recipeId)).length;

  const api: StoreApi = {
    state,
    syncStatus,
    lastSyncedAt,
    syncError,
    authUser: authSession?.user ?? null,
    authReady,
    authBusy,
    authAvailable: getRemoteSyncEnabled(),
    signIn,
    signUp,
    signOut,
    retrySync,
    saveProduct,
    deleteProduct,
    importProducts,
    saveProductCategory,
    deleteProductCategory,
    moveProductCategory,
    saveCategory,
    deleteCategory,
    moveCategory,
    saveEventType,
    saveEventMenu,
    deleteEventMenu,
    moveEventType,
    saveRecipe,
    deleteRecipe,
    saveService,
    deleteService,
    saveEvent,
    deleteEvent,
    saveTask,
    deleteTask,
    toggleTask,
    saveCombinedShoppingList,
    deleteCombinedShoppingList,
    setShoppingAmount,
    setCombinedShoppingAmount,
    setPurchasePlace,
    saveRequisites,
    usageInRecipes,
    usageInEvents,
  };

  const accountDataReady = authReady && (
    !activeAuthUserId ||
    hasAccountLocalSnapshot.current ||
    syncInitialized.current ||
    syncError !== null
  );

  return (
    <Ctx.Provider value={api}>
      {accountDataReady
        ? children
        : <div className="grid min-h-dvh place-items-center bg-pine-950 px-5 text-center text-[13px] text-sage">Проверяем аккаунт и загружаем данные…</div>}
    </Ctx.Provider>
  );
}

export function useStore(): StoreApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("StoreProvider отсутствует");
  return v;
}
