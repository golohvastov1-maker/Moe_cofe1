import type {
  EventPlan,
  EventService,
  EventTypeInfo,
  AdditionalShoppingItem,
  EventDish,
  IngredientRow,
  Product,
  ProductCategory,
  Recipe,
  Unit,
} from "./types";
import { DEFAULT_EVENT_TYPES, PRODUCT_CATEGORIES, compareProductCategories, isWeighed } from "./types";

export const uid = () =>
  Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);

export const round2 = (n: number) => Math.round(n * 100) / 100;

export const isGuestCountUnit = (unit: string): boolean => {
  const normalized = unit.toLocaleLowerCase("ru").replace(/[^а-яё]/g, "");
  return ["чел", "челк", "человек", "гост"].some((part) => normalized.includes(part));
};

export const fmtMoney = (n: number, digits = 0): string =>
  new Intl.NumberFormat("ru-RU", {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0,
  }).format(round2(n)) +
  "\u00A0₽";

export const fmtNum = (n: number): string =>
  new Intl.NumberFormat("ru-RU", {
    maximumFractionDigits: n < 10 ? 2 : n < 100 ? 1 : 0,
  }).format(round2(n));

export const comparePurchasePlaces = (a: string | null | undefined, b: string | null | undefined): number => {
  const placeA = a?.trim() ?? "";
  const placeB = b?.trim() ?? "";
  if (!placeA) return placeB ? 1 : 0;
  if (!placeB) return -1;
  return placeA.localeCompare(placeB, "ru");
};

export const parseNum = (s: string): number => {
  const n = parseFloat(s.replace(",", "."));
  return isNaN(n) ? 0 : n;
};

export const todayISO = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
};

export const addDaysISO = (n: number): string => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
};

export const fmtDateShort = (iso: string): string => {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00");
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("ru-RU", { day: "numeric", month: "short" }).replace(".", "");
};

export const fmtDateLong = (iso: string): string => {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00");
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
};

export const daysUntil = (iso: string): number => {
  const a = new Date(todayISO() + "T00:00:00").getTime();
  const b = new Date(iso + "T00:00:00").getTime();
  return Math.round((b - a) / 86400000);
};

export const daysUntilLabel = (iso: string): string => {
  const n = daysUntil(iso);
  if (n === 0) return "сегодня";
  if (n === 1) return "завтра";
  if (n === -1) return "вчера";
  if (n > 1) return `через ${n} дн.`;
  return `${-n} дн. назад`;
};

export const plural = (n: number, forms: [string, string, string]): string => {
  const abs = Math.abs(n) % 100;
  const d = abs % 10;
  if (abs > 10 && abs < 20) return forms[2];
  if (d === 1) return forms[0];
  if (d >= 2 && d <= 4) return forms[1];
  return forms[2];
};

export const recipeQuantityCountLabel = (recipe: Pick<Recipe, "calculateByTable">, count: number): string =>
  `${count} ${plural(count, recipe.calculateByTable ? ["стол", "стола", "столов"] : ["порция", "порции", "порций"])}`;

export const recipeCalculationCountLabel = (recipe: Pick<Recipe, "calculateByTable">, count: number): string =>
  `${count} ${plural(count, recipe.calculateByTable ? ["стол", "стола", "столов"] : ["человек", "человека", "человек"])}`;

export const scaleEventDish = (dish: EventDish, oldCount: number, newCount: number): EventDish => {
  const basis = dish.quantityBasis ?? { count: oldCount, portions: dish.portions };
  const count = basis.count > 0 ? basis.count : oldCount;
  const portions = basis.portions > 0 ? basis.portions : dish.portions;
  return {
    ...dish,
    portions: Math.max(1, Math.round(portions * newCount / count)),
    quantityBasis: { count, portions },
  };
};

export const ingredientCost = (row: IngredientRow, products: Product[]): number => {
  if (row.toTaste) return 0;
  const p = products.find((x) => x.id === row.productId);
  if (!p) return 0;
  if (isWeighed(p.unit)) return (row.amount / 1000) * p.price;
  return row.amount * p.price;
};

export const purchaseAmountWithProcessingLoss = (product: Product, usableAmount: number): number => {
  const lossPercent = Math.min(99.99, Math.max(0, product.processingLossPercent ?? 0));
  return Math.max(0, usableAmount) / (1 - lossPercent / 100);
};

export const amountLabel = (amount: number, unit: Unit): string => {
  if (isWeighed(unit) && amount >= 1000) {
    return `${fmtNum(amount / 1000)} ${unit}`;
  }
  return `${fmtNum(amount)} ${unit === "кг" ? "г" : unit === "л" ? "мл" : unit}`;
};

export const productPackageContent = (product: Product): { amount: number; unit: "г" | "мл" | "шт" } | null =>
  product.packageContent?.amount && product.packageContent.amount > 0
    ? product.packageContent
    : product.netWeight && product.netWeight > 0
      ? { amount: product.netWeight, unit: "г" }
      : null;

export const formatPackageContent = (amount: number, unit: "г" | "мл" | "шт"): string => {
  if (unit === "г" && amount >= 1000) return `${fmtNum(amount / 1000)} кг`;
  if (unit === "мл" && amount >= 1000) return `${fmtNum(amount / 1000)} л`;
  return `${fmtNum(amount)} ${unit}`;
};

export const productPackageContentLabel = (product: Product, packageAmount: number): string | null => {
  const content = productPackageContent(product);
  return content ? formatPackageContent(packageAmount * content.amount, content.unit) : null;
};

export const pieceAmountLabel = (product: Product, amount: number): string => {
  const unitAmount = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 6 }).format(amount);
  const base = `${unitAmount} ${product.unit}`;
  const content = productPackageContentLabel(product, amount);
  return content ? `${base} · ${content}` : base;
};

export const roundedPieceAmountLabel = (product: Product, amount: number): string => {
  const roundedAmount = Math.round((amount + Number.EPSILON) * 100) / 100;
  const base = `${fmtNum(roundedAmount)} ${product.unit}`;
  const content = productPackageContentLabel(product, amount);
  return content ? `${base} · ${content}` : base;
};

export const shoppingPieceAmountLabel = (
  product: Product,
  amount: number,
  requiredAmount = amount,
): string => {
  const base = `${fmtNum(ceilPurchaseAmount(amount))} ${product.unit}`;
  const content = productPackageContentLabel(product, requiredAmount);
  return content ? `${base} · ${content}` : base;
};

export const ceilPurchaseAmount = (amount: number): number => Math.ceil(amount - 1e-9);

export const recipeCost = (r: Recipe, products: Product[]): number =>
  r.ingredients.reduce((s, i) => s + ingredientCost(i, products), 0);

export const recipePerPortion = (r: Recipe, products: Product[]): number =>
  r.portions > 0 ? recipeCost(r, products) / r.portions : 0;

export const recipeFinalTotal = (r: Recipe, products: Product[]): number =>
  (r.markupMode ?? "percent") === "fixed"
    ? r.markupValue ?? 0
    : recipeCost(r, products) * (1 + (r.markupValue ?? 0) / 100);

export const recipeFinalPerPortion = (r: Recipe, products: Product[]): number =>
  r.portions > 0 ? recipeFinalTotal(r, products) / r.portions : 0;

export const recipeTotalWeight = (r: Recipe, products: Product[]): number => {
  return r.ingredients.reduce((sum, row) => {
    if (row.toTaste) return sum;
    const p = products.find((x) => x.id === row.productId);
    if (!p) return sum;
    if (isWeighed(p.unit)) {
      return sum + row.amount;
    }
    const content = productPackageContent(p);
    if (content?.unit === "г") {
      return sum + row.amount * content.amount;
    }
    return sum;
  }, 0);
};

export const servicesTotal = (rows: EventService[]): number =>
  rows.reduce((s, r) => s + r.price * r.quantity, 0);

export interface DishSummary {
  recipe: Recipe;
  dish: EventPlan["dishes"][number];
  rows: IngredientRow[];
  overridden: boolean;
  costPerPortion: number;
  clientPerPortion: number;
  perPortion: number;
  includedInEventTotal: boolean;
  showInClientInvoice: boolean;
}

export interface EventSummary {
  dishes: DishSummary[];
  foodCost: number;
  foodListTotal: number;
  dishDiscountSum: number;
  foodRevenue: number;
  eventDiscountSum: number;
  foodAfterDiscount: number;
  excludedDishesTotal: number;
  services: number;
  grand: number;
  portions: number;
  perGuest: number;
}

export function eventSummary(
  ev: EventPlan,
  recipes: Recipe[],
  products: Product[],
  eventTypes: EventTypeInfo[] = DEFAULT_EVENT_TYPES,
): EventSummary {
  const dishes: DishSummary[] = [];
  const excludedCategories = new Set(
    eventTypes.find((eventType) => eventType.name === ev.type)?.excludedDishCategories ?? [],
  );
  const hiddenInvoiceCategories = new Set(
    eventTypes.find((eventType) => eventType.name === ev.type)?.hiddenInvoiceDishCategories ?? [],
  );
  for (const dish of ev.dishes) {
    const recipe = recipes.find((r) => r.id === dish.recipeId);
    if (!recipe) continue;
    const overridden = dish.overrides !== null;
    const rows = dish.overrides ?? recipe.ingredients;
    const cost =
      rows.reduce((s, row) => s + ingredientCost(row, products), 0) / Math.max(1, recipe.portions);
    const pricePer = recipeFinalPerPortion(recipe, products);
    const clientPerPortion = pricePer * (1 - (dish.discount ?? 0) / 100);
    dishes.push({
      recipe,
      dish,
      rows,
      overridden,
      costPerPortion: cost,
      clientPerPortion,
      perPortion: cost,
      includedInEventTotal: !excludedCategories.has(recipe.category),
      showInClientInvoice: !hiddenInvoiceCategories.has(recipe.category),
    });
  }
  const foodCost = dishes.reduce((s, d) => s + d.costPerPortion * d.dish.portions, 0);
  const includedDishes = dishes.filter((dish) => dish.includedInEventTotal);
  const foodListTotal = includedDishes.reduce(
    (s, d) => s + recipeFinalPerPortion(d.recipe, products) * d.dish.portions,
    0,
  );
  const foodRevenue = includedDishes.reduce((s, d) => s + d.clientPerPortion * d.dish.portions, 0);
  const excludedDishesTotal = dishes
    .filter((dish) => !dish.includedInEventTotal)
    .reduce((s, d) => s + d.clientPerPortion * d.dish.portions, 0);
  const eventDiscountSum = (foodRevenue * (ev.discount ?? 0)) / 100;
  const foodAfterDiscount = foodRevenue - eventDiscountSum;
  const services = servicesTotal(ev.services);
  const grand = foodAfterDiscount + services;
  const portions = dishes.reduce((s, d) => s + d.dish.portions, 0);
  return {
    dishes,
    foodCost,
    foodListTotal,
    dishDiscountSum: foodListTotal - foodRevenue,
    foodRevenue,
    eventDiscountSum,
    foodAfterDiscount,
    excludedDishesTotal,
    services,
    grand,
    portions,
    perGuest: ev.guests > 0 ? grand / ev.guests : 0,
  };
}

export interface ShoppingRow {
  product: Product;
  amount: number;
  requiredAmount: number;
  cost: number;
  clientAmount?: number;
  clientNotes?: string;
  usedInDishes?: { name: string; amount: string }[];
}

export const additionalShoppingProductId = (item: AdditionalShoppingItem): string =>
  item.productId ?? `custom:${item.id}`;

export function getAdditionalShoppingProduct(
  item: AdditionalShoppingItem,
  products: Product[],
): Product | undefined {
  if (item.productId) {
    const product = products.find((entry) => entry.id === item.productId);
    if (product) return product;
  }
  if (!item.name?.trim()) return undefined;
  return {
    id: additionalShoppingProductId(item),
    name: item.name.trim(),
    unit: item.unit ?? "шт",
    category: item.category ?? "Прочие",
    price: item.price ?? 0,
    netWeight: null,
    packageContent: null,
    updatedAt: "",
  };
}

export function buildShopping(
  ev: EventPlan,
  recipes: Recipe[],
  products: Product[],
  categories: string[] = PRODUCT_CATEGORIES,
): ShoppingRow[] {
  const map = new Map<string, { amount: number; additionalAmount: number; clientAmount: number; notes: string[]; dishes: Map<string, number> }>();
  for (const dish of ev.dishes) {
    const recipe = recipes.find((r) => r.id === dish.recipeId);
    if (!recipe || recipe.portions <= 0) continue;
    const k = dish.portions / recipe.portions;
    const rows = dish.overrides ?? recipe.ingredients;
    for (const row of rows) {
      if (row.toTaste) continue;
      const existing = map.get(row.productId);
      const entry = existing ?? { amount: 0, additionalAmount: 0, clientAmount: 0, notes: [], dishes: new Map<string, number>() };
      const totalAmount = row.amount * k;
      if (row.clientProvided) {
        entry.clientAmount += totalAmount;
        entry.notes.push(`${recipe.name}: ${amountLabel(totalAmount, products.find((p) => p.id === row.productId)?.unit ?? "шт")} (клиент)`);
      } else {
        entry.amount += totalAmount;
      }
      const currentDishAmount = entry.dishes.get(recipe.name) ?? 0;
      entry.dishes.set(recipe.name, currentDishAmount + totalAmount);
      map.set(row.productId, entry);
    }
  }
  for (const item of ev.additionalShoppingItems ?? []) {
    const product = getAdditionalShoppingProduct(item, products);
    if (!product) continue;
    const entry = map.get(product.id) ?? { amount: 0, additionalAmount: 0, clientAmount: 0, notes: [], dishes: new Map<string, number>() };
    entry.additionalAmount += item.amount;
    entry.dishes.set("Дополнительная закупка", (entry.dishes.get("Дополнительная закупка") ?? 0) + item.amount);
    map.set(product.id, entry);
  }
  const out: ShoppingRow[] = [];
  for (const [pid, entry] of map) {
    const product = products.find((p) => p.id === pid)
      ?? (ev.additionalShoppingItems ?? []).map((item) => getAdditionalShoppingProduct(item, products)).find((item) => item?.id === pid);
    if (product) {
      const requiredPurchaseAmount = purchaseAmountWithProcessingLoss(product, entry.amount) + entry.additionalAmount;
      const usedInDishes = Array.from(entry.dishes.entries()).map(([name, amount]) => ({
        name,
        amount: isWeighed(product.unit) ? amountLabel(amount, product.unit) : pieceAmountLabel(product, amount),
      }));
      out.push({
        product,
        amount: isWeighed(product.unit) ? requiredPurchaseAmount : ceilPurchaseAmount(requiredPurchaseAmount),
        requiredAmount: requiredPurchaseAmount,
        cost: ingredientCost({ productId: pid, amount: isWeighed(product.unit) ? requiredPurchaseAmount : ceilPurchaseAmount(requiredPurchaseAmount) }, [product, ...products]),
        clientAmount: entry.clientAmount,
        clientNotes: entry.notes.length > 0 ? entry.notes.join("; ") : undefined,
        usedInDishes,
      });
    }
  }
  return out.sort((a, b) => {
    const catOrder = compareProductCategories(a.product.category, b.product.category, categories);
    if (catOrder !== 0) return catOrder;
    return a.product.name.localeCompare(b.product.name, "ru");
  });
}

export const shoppingStatusAmount = (
  event: EventPlan,
  productId: string,
  field: "bought" | "inStock",
  requiredAmount: number,
): number => {
  const amounts = field === "bought" ? event.boughtAmounts : event.inStockAmounts;
  if (amounts && Object.prototype.hasOwnProperty.call(amounts, productId)) {
    return Math.max(0, Math.min(requiredAmount, amounts[productId] ?? 0));
  }
  return event[field]?.includes(productId) ? requiredAmount : 0;
};

export interface MultiShoppingRow {
  product: Product;
  amount: number;
  requiredAmount: number;
  cost: number;
  perEvent: { eventId: string; eventName: string; amount: number }[];
}

export function buildMultiShopping(
  events: EventPlan[],
  recipes: Recipe[],
  products: Product[],
  categories: string[] = PRODUCT_CATEGORIES,
): MultiShoppingRow[] {
  const map = new Map<string, { perEvent: Map<string, { recipeAmount: number; additionalAmount: number }> }>();
  const additionalProducts = new Map<string, Product>();
  for (const ev of events) {
    for (const dish of ev.dishes) {
      const recipe = recipes.find((r) => r.id === dish.recipeId);
      if (!recipe || recipe.portions <= 0) continue;
      const k = dish.portions / recipe.portions;
      const rows = dish.overrides ?? recipe.ingredients;
      for (const row of rows) {
        if (row.clientProvided || row.toTaste) continue;
        let entry = map.get(row.productId);
        if (!entry) {
          entry = { perEvent: new Map() };
          map.set(row.productId, entry);
        }
        const eventAmount = entry.perEvent.get(ev.id) ?? { recipeAmount: 0, additionalAmount: 0 };
        eventAmount.recipeAmount += row.amount * k;
        entry.perEvent.set(ev.id, eventAmount);
      }
    }
    for (const item of ev.additionalShoppingItems ?? []) {
      const product = getAdditionalShoppingProduct(item, products);
      if (!product) continue;
      const productId = product.id;
      additionalProducts.set(productId, product);
      let entry = map.get(productId);
      if (!entry) {
        entry = { perEvent: new Map() };
        map.set(productId, entry);
      }
      const eventAmount = entry.perEvent.get(ev.id) ?? { recipeAmount: 0, additionalAmount: 0 };
      eventAmount.additionalAmount += item.amount;
      entry.perEvent.set(ev.id, eventAmount);
    }
  }
  const out: MultiShoppingRow[] = [];
  for (const [pid, entry] of map) {
    const product = products.find((p) => p.id === pid) ?? additionalProducts.get(pid);
    if (!product) continue;
    const requiredAmount = Array.from(entry.perEvent.values()).reduce(
      (sum, eventAmount) => sum + purchaseAmountWithProcessingLoss(product, eventAmount.recipeAmount) + eventAmount.additionalAmount,
      0,
    );
    const amount = Array.from(entry.perEvent.values()).reduce((sum, eventAmount) => {
      const purchaseAmount = purchaseAmountWithProcessingLoss(product, eventAmount.recipeAmount) + eventAmount.additionalAmount;
      return sum + (isWeighed(product.unit) ? purchaseAmount : ceilPurchaseAmount(purchaseAmount));
    }, 0);
    out.push({
      product,
      amount,
      requiredAmount,
      cost: ingredientCost({ productId: pid, amount }, [product, ...products]),
      perEvent: [...entry.perEvent.entries()].map(([eventId, eventAmount]) => ({
        eventId,
        eventName: events.find((ev) => ev.id === eventId)?.name ?? "",
        amount: eventAmount.recipeAmount + eventAmount.additionalAmount,
      })),
    });
  }
  return out.sort((a, b) => {
    const catOrder = compareProductCategories(a.product.category, b.product.category, categories);
    if (catOrder !== 0) return catOrder;
    return a.product.name.localeCompare(b.product.name, "ru");
  });
}

import type { CombinedShoppingItem, CombinedShoppingList } from "./types";

export function buildCombinedShoppingList(
  name: string,
  events: EventPlan[],
  recipes: Recipe[],
  products: Product[],
  existingList?: CombinedShoppingList,
  categories: string[] = PRODUCT_CATEGORIES,
): CombinedShoppingList {
  const now = todayISO();
  const items: CombinedShoppingItem[] = [];
  
  // Собираем данные по всем продуктам
  const productMap = new Map<string, {
    eventAmounts: Map<string, { recipeAmount: number; additionalAmount: number }>;
    usedIn: Map<string, { eventName: string; dishes: Map<string, number> }>;
  }>();
  const additionalProducts = new Map<string, Product>();
  
  for (const ev of events) {
    for (const dish of ev.dishes) {
      const recipe = recipes.find((r) => r.id === dish.recipeId);
      if (!recipe || recipe.portions <= 0) continue;
      
      const k = dish.portions / recipe.portions;
      const rows = dish.overrides ?? recipe.ingredients;
      
      for (const row of rows) {
        if (row.clientProvided || row.toTaste) continue; // Пропускаем продукты клиента и позиции "по вкусу"
        
        const product = products.find((p) => p.id === row.productId);
        if (!product) continue;
        
        const totalAmount = row.amount * k;
        
        let entry = productMap.get(row.productId);
        if (!entry) {
          entry = { eventAmounts: new Map(), usedIn: new Map() };
          productMap.set(row.productId, entry);
        }
        
        const eventAmount = entry.eventAmounts.get(ev.id) ?? { recipeAmount: 0, additionalAmount: 0 };
        eventAmount.recipeAmount += totalAmount;
        entry.eventAmounts.set(ev.id, eventAmount);
        
        let eventEntry = entry.usedIn.get(ev.id);
        if (!eventEntry) {
          eventEntry = { eventName: ev.name, dishes: new Map() };
          entry.usedIn.set(ev.id, eventEntry);
        }
        
        const currentDishAmount = eventEntry.dishes.get(recipe.name) ?? 0;
        eventEntry.dishes.set(recipe.name, currentDishAmount + totalAmount);
      }
    }
    for (const item of ev.additionalShoppingItems ?? []) {
      const product = getAdditionalShoppingProduct(item, products);
      if (!product) continue;
      const productId = product.id;
      additionalProducts.set(productId, product);
      let entry = productMap.get(productId);
      if (!entry) {
        entry = { eventAmounts: new Map(), usedIn: new Map() };
        productMap.set(productId, entry);
      }
      const eventAmount = entry.eventAmounts.get(ev.id) ?? { recipeAmount: 0, additionalAmount: 0 };
      eventAmount.additionalAmount += item.amount;
      entry.eventAmounts.set(ev.id, eventAmount);
      let eventEntry = entry.usedIn.get(ev.id);
      if (!eventEntry) {
        eventEntry = { eventName: ev.name, dishes: new Map() };
        entry.usedIn.set(ev.id, eventEntry);
      }
      eventEntry.dishes.set(
        "Дополнительная закупка",
        (eventEntry.dishes.get("Дополнительная закупка") ?? 0) + item.amount,
      );
    }
  }
  
  // Преобразуем в массив CombinedShoppingItem
  for (const [productId, data] of productMap) {
    const product = products.find((p) => p.id === productId) ?? additionalProducts.get(productId);
    if (!product) continue;
    const existingItem = existingList?.items.find((item) => item.productId === productId);
    
    const usedIn = Array.from(data.usedIn.entries()).map(([eventId, eventData]) => ({
      eventId,
      eventName: eventData.eventName,
      dishes: Array.from(eventData.dishes.entries()).map(([recipeName, amount]) => ({
        recipeName,
        amount,
      })),
    }));
    const requiredAmount = Array.from(data.eventAmounts.values()).reduce(
      (sum, eventAmount) => sum + purchaseAmountWithProcessingLoss(product, eventAmount.recipeAmount) + eventAmount.additionalAmount,
      0,
    );
    const amount = Array.from(data.eventAmounts.values()).reduce((sum, eventAmount) => {
      const purchaseAmount = purchaseAmountWithProcessingLoss(product, eventAmount.recipeAmount) + eventAmount.additionalAmount;
      return sum + (isWeighed(product.unit) ? purchaseAmount : ceilPurchaseAmount(purchaseAmount));
    }, 0);
    const boughtAmount = Array.from(data.eventAmounts.entries()).reduce((sum, [eventId, eventAmount]) => {
      const event = events.find((entry) => entry.id === eventId);
      const exactAmount = purchaseAmountWithProcessingLoss(product, eventAmount.recipeAmount) + eventAmount.additionalAmount;
      const required = isWeighed(product.unit) ? exactAmount : ceilPurchaseAmount(exactAmount);
      return sum + (event ? shoppingStatusAmount(event, productId, "bought", required) : 0);
    }, 0);
    const inStockAmount = Array.from(data.eventAmounts.entries()).reduce((sum, [eventId, eventAmount]) => {
      const event = events.find((entry) => entry.id === eventId);
      const exactAmount = purchaseAmountWithProcessingLoss(product, eventAmount.recipeAmount) + eventAmount.additionalAmount;
      const required = isWeighed(product.unit) ? exactAmount : ceilPurchaseAmount(exactAmount);
      return sum + (event ? shoppingStatusAmount(event, productId, "inStock", required) : 0);
    }, 0);
    
    items.push({
      productId,
      ...(products.some((entry) => entry.id === productId) ? {} : { customProduct: product }),
      amount,
      requiredAmount,
      cost: ingredientCost({ productId, amount }, [product, ...products]),
      boughtAmount: Math.min(amount, boughtAmount),
      inStockAmount: Math.min(amount, inStockAmount),
      bought: boughtAmount >= amount,
      inStock: inStockAmount >= amount,
      purchasePlace: existingItem?.purchasePlace ?? [...new Set(
        events.map((event) => event.purchasePlaces?.[productId]?.trim()).filter((place): place is string => Boolean(place)),
      )].join(", "),
      usedIn,
    });
  }
  
  // Сортируем по категориям
  items.sort((a, b) => {
    const productA = products.find((p) => p.id === a.productId) ?? a.customProduct;
    const productB = products.find((p) => p.id === b.productId) ?? b.customProduct;
    if (!productA || !productB) return 0;
    
    const catOrder = compareProductCategories(productA.category, productB.category, categories);
    if (catOrder !== 0) return catOrder;
    return productA.name.localeCompare(productB.name, "ru");
  });
  
  return {
    id: existingList?.id ?? uid(),
    name,
    eventIds: events.map((e) => e.id),
    items,
    createdAt: existingList?.createdAt ?? now,
    updatedAt: now,
  };
}

export interface PriceRowInput {
  name: string;
  unit: Unit;
  price: number;
  category?: ProductCategory;
}

function normalizeCategory(raw: string): ProductCategory | undefined {
  const s = raw.trim().toLowerCase();
  if (!s) return undefined;
  const found = PRODUCT_CATEGORIES.find((c) => c.toLowerCase() === s);
  if (found) return found;
  if (s.startsWith("овощ")) return "Овощи";
  if (s.startsWith("фрукт")) return "Фрукты";
  if (s.startsWith("мяс")) return "Мясо";
  if (s.startsWith("рыб")) return "Рыба";
  if (s.startsWith("консер")) return "Консерванты";
  if (s.startsWith("молоч") || s.startsWith("молоко")) return "Молочное";
  if (s.startsWith("бакал")) return "Бакалея";
  if (s.startsWith("специ")) return "Специи";
  if (s.includes("масло") || s.includes("соус")) return "Масло и соусы";
  if (s.startsWith("зелен")) return "Зелень";
  return raw.trim();
}

function normalizeUnit(raw: string): Unit {
  const s = raw.trim().toLowerCase().replace(".", "");
  const found = ["кг", "л", "шт", "упак", "пучок", "зубчик"].find((u) => u === s);
  if (found) return found as Unit;
  if (s.startsWith("кг") || s === "kg") return "кг";
  if (s.startsWith("л") || s === "l") return "л";
  if (s.startsWith("шт")) return "шт";
  if (s.startsWith("уп")) return "упак";
  return "кг";
}

function splitCsvLine(line: string): string[] {
  const delim = line.includes(";") ? ";" : ",";
  return line.split(delim).map((c) => c.replace(/^"|"$/g, "").trim());
}

export async function parsePriceFile(file: File): Promise<PriceRowInput[]> {
  let grid: string[][];
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
    const XLSX = await import("xlsx");
    const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
    const ws = wb.Sheets[wb.SheetNames[0]];
    grid = (XLSX.utils.sheet_to_json(ws, { header: 1 }) as unknown[][]).map((r) =>
      r.map((c) => (c === undefined || c === null ? "" : String(c))),
    );
  } else {
    const text = await file.text();
    grid = text
      .replace(/^\uFEFF/, "")
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0)
      .map(splitCsvLine);
  }

  let catIdx = 3;
  if (grid.length > 0) {
    const headerIdx = grid[0].findIndex((c) => c.toLowerCase().includes("категор"));
    if (headerIdx >= 0) catIdx = headerIdx;
  }

  const priceOf = (cells: string[]) => parseNum(cells[2] ?? "");
  if (grid.length > 1 && priceOf(grid[0]) <= 0 && priceOf(grid[1]) > 0) {
    grid = grid.slice(1);
  }

  const out: PriceRowInput[] = [];
  for (const cells of grid) {
    const name = (cells[0] ?? "").trim();
    const price = priceOf(cells);
    if (!name || price <= 0) continue;
    const category = normalizeCategory(cells[catIdx] ?? "");
    out.push({
      name,
      unit: normalizeUnit(cells[1] ?? "кг"),
      price: round2(price),
      ...(category ? { category } : {}),
    });
  }
  return out;
}

export function productsToCsv(products: Product[]): string {
  const esc = (s: string) => (s.includes(";") ? `"${s}"` : s);
  return [
    "Название;Ед.;Цена;Категория",
    ...products.map(
      (p) =>
        `${esc(p.name)};${p.unit};${String(p.price).replace(".", ",")};${esc(p.category ?? "Прочие")}`,
    ),
  ].join("\r\n");
}

export function downloadText(filename: string, text: string) {
  const blob = new Blob(["\uFEFF" + text], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
