/* TPP_FOUNDATION_V12104 */
// Town Pizza Planet — persistent data layer
// Uses MongoDB when MONGODB_URI is configured (recommended for Render),
// otherwise falls back to local JSON files for development.

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { atomicJson, serializeByKey, checkStaging } = require('./reliabilityV152');
const orderWrites = serializeByKey();
const availabilityWrites = serializeByKey();

const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const ORDERS_FILE = path.join(DATA_DIR, 'orders.json');
const AVAILABILITY_FILE = path.join(DATA_DIR, 'availability.json');

let mode = 'file';
let mongoose = null;
let SessionModel = null;
let OrderModel = null;
let AvailabilityModel = null;

const sessions = new Map();
const orders = [];
const availability = new Map();

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function nowIso() {
  return new Date().toISOString();
}

function istDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  return Object.fromEntries(parts.filter(p => p.type !== 'literal').map(p => [p.type, p.value]));
}

function todayKey() {
  const p = istDateParts();
  return `${p.year}${p.month}${p.day}`;
}

async function initMongo() {
  mongoose = require('mongoose');
  await mongoose.connect(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 10000,
  });

  const sessionSchema = new mongoose.Schema({
    user_id: { type: String, unique: true, index: true },
    state: { type: String, default: 'IDLE' },
    lang: { type: String, default: null },
    cart: { type: Array, default: [] },
    pending_item: { type: Object, default: null },
    pending_combo: { type: Object, default: null },
    location: { type: Object, default: null },
    landmark: { type: String, default: null },
    address: { type: String, default: null },
    last_activity: { type: Number, default: 0 },
  }, { timestamps: false, collection: 'sessions' });

  const orderSchema = new mongoose.Schema({
    id: Number,
    order_id: { type: String, unique: true, index: true },
    user_id: { type: String, index: true },
    user_name: String,
    items: Array,
    subtotal: Number,
    total: Number,
    free_delivery: Boolean,
    payment_method: String,
    location: Object,
    landmark: String,
    address: String,
    status: { type: String, index: true },
    language: String,
    created_at: { type: Date, index: true },
    updated_at: Date,
    delivery_zone: String,
    delivery_zone_id: String,
    delivery_charge: { type: Number, default: 0 },
    source: String,
    restaurant_note: String,
    coupon: Object,
    rewards: Object,
    customer_account_id: String,
    customer_device_hash: String,
    checkout_request_key: String,
    checkout_payload_hash: String,
    estimated_minutes: { type: Number, default: 30 },
    lifecycle_v12104: Object,
  }, { collection: 'orders' });

  SessionModel = mongoose.models.TPP_Session || mongoose.model('TPP_Session', sessionSchema);
  OrderModel = mongoose.models.TPP_Order || mongoose.model('TPP_Order', orderSchema);

  const availabilitySchema = new mongoose.Schema({
    kind: { type: String, required: true },
    item_id: { type: String, required: true },
    available: { type: Boolean, required: true, default: true },
    updated_at: { type: Date, default: Date.now },
  }, { collection: 'availability' });
  availabilitySchema.index({ kind: 1, item_id: 1 }, { unique: true });
  AvailabilityModel = mongoose.models.TPP_Availability || mongoose.model('TPP_Availability', availabilitySchema);

  const sessionDocs = await SessionModel.find().lean();
  sessionDocs.forEach(doc => sessions.set(doc.user_id, normalizeSession(doc)));

  const availabilityDocs = await AvailabilityModel.find().lean();
  availability.clear();
  availabilityDocs.forEach(doc => availability.set(`${doc.kind}:${doc.item_id}`, Boolean(doc.available)));

  const orderDocs = await OrderModel.find().sort({ created_at: -1 }).lean();
  orders.splice(0, orders.length, ...orderDocs.map(normalizeOrder));
  mode = 'mongo';

  console.log(`✅ MongoDB connected. Sessions: ${sessions.size}, Orders: ${orders.length}`);
}

function loadFile() {
  ensureDataDir();
  try {
    if (fs.existsSync(SESSIONS_FILE)) {
      const raw = JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf8'));
      Object.entries(raw).forEach(([userId, data]) => sessions.set(userId, normalizeSession(data)));
    }
  } catch (err) {
    console.warn('⚠️ Could not load sessions.json:', err.message);
  }
  try {
    if (fs.existsSync(ORDERS_FILE)) {
      const raw = JSON.parse(fs.readFileSync(ORDERS_FILE, 'utf8'));
      orders.splice(0, orders.length, ...raw.map(normalizeOrder));
    }
  } catch (err) {
    console.warn('⚠️ Could not load orders.json:', err.message);
  }
  try {
    availability.clear();
    if (fs.existsSync(AVAILABILITY_FILE)) {
      const raw = JSON.parse(fs.readFileSync(AVAILABILITY_FILE, 'utf8'));
      if (raw && typeof raw === 'object') Object.entries(raw).forEach(([key, value]) => availability.set(key, Boolean(value)));
    }
  } catch (err) {
    console.warn('⚠️ Could not load availability.json:', err.message);
  }
  mode = 'file';
  console.log(`✅ Local JSON database ready. Sessions: ${sessions.size}, Orders: ${orders.length}`);
}

async function initDatabase() {
  checkStaging(process.env);
  if (process.env.REQUIRE_MONGODB === 'true' && !process.env.MONGODB_URI) throw Error('MongoDB required but URI missing.');
  if (process.env.MONGODB_URI) {
    try {
      await initMongo();
      return;
    } catch (err) {
      console.error('❌ MongoDB connection failed:', err.message);
      if (process.env.REQUIRE_MONGODB === 'true' || process.env.NODE_ENV === 'production' || process.env.RENDER === 'true') throw err;
      console.warn('⚠️ Falling back to local JSON storage.');
    }
  }
  loadFile();
}

function normalizeSession(data = {}) {
  return {
    user_id: data.user_id,
    state: data.state || 'IDLE',
    lang: data.lang || null,
    cart: Array.isArray(data.cart) ? data.cart : [],
    pending_item: data.pending_item || null,
    pending_combo: data.pending_combo || null,
    location: data.location || null,
    landmark: data.landmark || null,
    address: data.address || null,
    last_activity: data.last_activity || Date.now(),
  };
}

const lifecycleV12104 = require('./lifecycleV12104');
function normalizeOrder(data = {}) {
  return {
    id: data.id,
    order_id: data.order_id,
    user_id: data.user_id,
    user_name: data.user_name || 'Customer',
    items: Array.isArray(data.items) ? data.items : [],
    subtotal: Number(data.subtotal ?? data.total ?? 0),
    total: Number(data.total ?? 0),
    free_delivery: data.free_delivery !== false,
    payment_method: data.payment_method || 'COD',
    location: data.location || null,
    landmark: data.landmark || null,
    address: data.address || null,
    language: data.language || 'en',
    status: data.status || 'received',
    created_at: data.created_at instanceof Date ? data.created_at.toISOString() : (data.created_at || nowIso()),
    updated_at: data.updated_at instanceof Date ? data.updated_at.toISOString() : (data.updated_at || nowIso()),
    delivery_zone: data.delivery_zone || null,
    delivery_zone_id: data.delivery_zone_id || null,
    delivery_charge: Number(data.delivery_charge || 0),
    source: data.source || 'whatsapp',
    restaurant_note: data.restaurant_note || '',
    coupon: data.coupon || null,
    rewards: data.rewards || null,
    customer_account_id: data.customer_account_id || null,
    customer_device_hash: data.customer_device_hash || null,
    checkout_request_key: data.checkout_request_key || null,
    checkout_payload_hash: data.checkout_payload_hash || null,
    estimated_minutes: Number(data.estimated_minutes || 30),
    lifecycle_v12104: lifecycleV12104.normalize(data.lifecycle_v12104),
  };
}

function persistSession(session) {
  if (mode === 'mongo' && SessionModel) {
    SessionModel.updateOne({ user_id: session.user_id }, { $set: session }, { upsert: true }).catch(err =>
      console.error('⚠️ Session persistence failed:', err.message)
    );
    return;
  }
  ensureDataDir();
  const out = Object.fromEntries(sessions.entries());
  atomicJson(SESSIONS_FILE, out);
}

function getAvailabilityOverride(kind, itemId) {
  const key = `${String(kind || '').trim().toLowerCase()}:${String(itemId || '').trim().toUpperCase()}`;
  return availability.has(key) ? availability.get(key) : null;
}

async function setAvailability(kind, itemId, available) {
  const k = String(kind || '').trim().toLowerCase();
  const id = String(itemId || '').trim().toUpperCase();
  if (!['item', 'combo', 'family'].includes(k) || !id) throw new Error('Invalid availability target');
  const value = Boolean(available);
  return availabilityWrites(`${k}:${id}`, async () => {
  if (mode === 'mongo' && AvailabilityModel) {
    await AvailabilityModel.updateOne({ kind: k, item_id: id }, { $set: { kind: k, item_id: id, available: value, updated_at: new Date() } }, { upsert: true });
  } else {
    ensureDataDir();
    const out = Object.fromEntries(availability.entries());
    out[`${k}:${id}`] = value;
    atomicJson(AVAILABILITY_FILE, out);
  }
  availability.set(`${k}:${id}`, value);
  return value;
  });
}

function getAllAvailabilityOverrides() { return Object.fromEntries(availability.entries()); }

function getSession(userId) {
  if (!sessions.has(userId)) {
    const session = normalizeSession({ user_id: userId });
    sessions.set(userId, session);
    persistSession(session);
  }
  return sessions.get(userId);
}

function touch(userId) {
  const session = getSession(userId);
  session.last_activity = Date.now();
  persistSession(session);
  return session;
}

function updateSessionState(userId, state) { const s = getSession(userId); s.state = state; touch(userId); }
function updateSessionCart(userId, cart) { const s = getSession(userId); s.cart = cart; touch(userId); }
function setPendingItem(userId, item) { const s = getSession(userId); s.pending_item = item || null; touch(userId); }
function setPendingCombo(userId, combo) { const s = getSession(userId); s.pending_combo = combo || null; touch(userId); }
function setLanguage(userId, lang) { const s = getSession(userId); s.lang = lang; touch(userId); }
function setLocation(userId, location) { const s = getSession(userId); s.location = location || null; touch(userId); }
function setLandmark(userId, landmark) { const s = getSession(userId); s.landmark = landmark || null; touch(userId); }
function setAddress(userId, address) { const s = getSession(userId); s.address = address || null; touch(userId); }

function resetSession(userId) {
  const existing = sessions.get(userId);
  const session = normalizeSession({ user_id: userId, lang: existing?.lang || null });
  sessions.set(userId, session);
  persistSession(session);
}

function generateOrderId() {
  const prefix = `TPP-${todayKey()}`;
  const todayOrders = orders.filter(o => String(o.order_id || '').startsWith(prefix));
  let seq = 0;
  for (const order of todayOrders) {
    const n = Number(String(order.order_id).split('-').pop());
    if (Number.isFinite(n)) seq = Math.max(seq, n);
  }
  return `${prefix}-${String(seq + 1).padStart(3, '0')}`;
}

async function createOrder(userId, userName, items, subtotal, total, details = {}) {
  return orderWrites('__create__', async () => {
  const orderId = generateOrderId();
  const now = nowIso();
  const order = normalizeOrder({
    id: orders.length + 1,
    order_id: orderId,
    user_id: userId,
    user_name: userName || 'Customer',
    items,
    subtotal,
    total,
    free_delivery: details.free_delivery === true,
    payment_method: 'COD',
    location: details.location || null,
    landmark: details.landmark || null,
    address: details.address || null,
    language: details.language || 'en',
    delivery_zone: details.delivery_zone || null,
    delivery_zone_id: details.delivery_zone_id || null,
    delivery_charge: Number(details.delivery_charge || 0),
    source: details.source || 'whatsapp',
    restaurant_note: details.restaurant_note || '',
    coupon: details.coupon || null,
    rewards: details.rewards || null,
    customer_account_id: details.customer_account_id || null,
    customer_device_hash: details.customer_device_hash || null,
    checkout_request_key: details.checkout_request_key || null,
    checkout_payload_hash: details.checkout_payload_hash || null,
    estimated_minutes: Number(details.estimated_minutes || 30),
    status: 'received',
    lifecycle_v12104: lifecycleV12104.record(null, 'received', now),
    created_at: now,
    updated_at: now,
  });
  if (mode === 'mongo' && OrderModel) {
    await OrderModel.create(order);
    orders.push(order);
  } else {
    ensureDataDir();
    atomicJson(ORDERS_FILE, [...orders, order]);
    orders.push(order);
  }
  return orderId;
  });
}

async function updateOrderStatus(orderId, status) {
  return orderWrites(orderId, async () => {
  const order = orders.find(o => o.order_id === orderId);
  if (!order) return null;
  const transitionAtV12104 = nowIso();
  const next = {status, updated_at: transitionAtV12104, lifecycle_v12104: order.status !== status ? lifecycleV12104.record(order.lifecycle_v12104, status, transitionAtV12104) : order.lifecycle_v12104};
  if (mode === 'mongo' && OrderModel) {
    const result = await OrderModel.updateOne({ order_id: orderId, status: order.status }, { $set: next });
    if (result.matchedCount !== 1) throw Error('Order status changed or order missing; refresh before retrying.');
  } else {
    ensureDataDir();
    atomicJson(ORDERS_FILE, orders.map(o => o === order ? {...o,...next} : o));
  }
  Object.assign(order, next);
  return order;
  });
}

/* TPP_ORDER_SORT_V146 */
const {newestPlaced}=require('./orderSortV146');
function getAllOrders() { return orders.slice().sort(newestPlaced); }

function getOrders(status = null, limit = 100) {
  const filtered = status ? orders.filter(o => o.status === status) : orders;
  return filtered.slice().sort(newestPlaced).slice(0, Math.max(1, Math.min(limit, 500)));
}

function getTodayOrders() {
  const key = todayKey();
  return orders.filter(o => String(o.order_id || '').startsWith(`TPP-${key}`)).sort(newestPlaced);
}

function getOrdersByPhone(phone, limit = 10) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return [];
  return orders
    .filter(o => String(o.user_id || '').replace(/\D/g, '').includes(digits))
    .slice()
    .sort(newestPlaced)
    .slice(0, Math.max(1, Math.min(Number(limit) || 10, 50)));
}

function getTodayStats() {
  const list = getTodayOrders();
  const nonCancelled = list.filter(o => o.status !== 'cancelled');
  return {
    count: nonCancelled.length,
    revenue: nonCancelled.reduce((sum, o) => sum + Number(o.total || 0), 0),
    received: list.filter(o => o.status === 'received').length,
    preparing: list.filter(o => o.status === 'preparing').length,
    ready: list.filter(o => o.status === 'ready').length,
    outForDelivery: list.filter(o => o.status === 'out_for_delivery').length,
    delivered: list.filter(o => o.status === 'delivered').length,
    cancelled: list.filter(o => o.status === 'cancelled').length,
  };
}

function getOrderById(orderId) { return orders.find(o => o.order_id === orderId) || null; }
function getTodayOrderCount() { return getTodayOrders().length; }
function getMongoose() { return mongoose; }
function getDatabaseMode() { return mode; }

module.exports = {
  initDatabase,
  getSession,
  updateSessionState,
  updateSessionCart,
  setPendingItem,
  setPendingCombo,
  setLanguage,
  setLocation,
  setLandmark,
  setAddress,
  resetSession,
  createOrder,
  updateOrderStatus,
  getOrders,
  getAllOrders,
  getTodayOrders,
  getTodayStats,
  getOrderById,
  getOrdersByPhone,
  generateOrderId,
  getTodayOrderCount,
  getMongoose,
  getDatabaseMode,
  getAvailabilityOverride,
  getAllAvailabilityOverrides,
  setAvailability,
};
