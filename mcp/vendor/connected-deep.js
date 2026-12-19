// The detailed read (runner/connected-deep.js) → compact summaries a marketer can read, and the leaks they prove.
// Summaries go into connected.json (kept with the report); the full API answers stay in raw/ (never committed).
// No buyer details exist in any of this: audiences come as name, type and size only.

const num = v => (v == null || v === '' ? 0 : Number(v));
const r2 = x => Math.round(x * 100) / 100;
const cut = (s, n = 280) => (s == null ? null : String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s));
const pick = (list, ...types) => { for (const t of types) { const v = (list || []).find(a => a.action_type === t)?.value; if (v != null) return num(v); } return 0; };
// Meta writes times like 2026-11-09T10:00:00+0000; make the offset readable everywhere
const when = t => (t ? Date.parse(String(t).replace(/([+-]\d\d)(\d\d)$/, '$1:$2')) || null : null);
const BUY = ['purchase', 'offsite_conversion.fb_pixel_purchase', 'omni_purchase'];

function metaMetrics(row) {
  if (!row) return null;
  const spend = num(row.spend), purchases = pick(row.actions, ...BUY), value = pick(row.action_values, ...BUY);
  return { spend: r2(spend), impressions: num(row.impressions), reach: num(row.reach), frequency: r2(num(row.frequency)),
    linkClicks: num(row.inline_link_clicks), ctr: r2(num(row.ctr)), cpm: r2(num(row.cpm)),
    addToCart: pick(row.actions, 'add_to_cart', 'offsite_conversion.fb_pixel_add_to_cart'),
    checkouts: pick(row.actions, 'initiate_checkout', 'offsite_conversion.fb_pixel_initiate_checkout'),
    purchases, value: r2(value), roas: spend ? r2(value / spend) : null, cpa: purchases ? r2(spend / purchases) : null };
}

const GENDER = { 1: 'men', 2: 'women' };
function metaTargeting(t = {}) {
  const g = t.geo_locations || {}, flex = (t.flexible_spec || []).flatMap(f => Object.values(f).flat()).map(x => x?.name).filter(Boolean);
  return {
    ages: t.age_min || t.age_max ? `${t.age_min || 18}-${t.age_max || '65+'}` : 'all',
    genders: (t.genders || []).map(x => GENDER[x]).filter(Boolean).join(', ') || 'all',
    places: [...(g.countries || []), ...['regions', 'cities', 'zips', 'custom_locations'].flatMap(k => (g[k] || []).map(x => x.name || x.key))].slice(0, 15),
    excludedPlaces: Object.values(t.excluded_geo_locations || {}).flat().map(x => x?.name || x).filter(Boolean).slice(0, 10),
    interests: [...new Set([...flex, ...(t.interests || []).map(x => x.name)])].slice(0, 25),
    audiences: (t.custom_audiences || []).map(a => a.name || a.id),
    excludedAudiences: (t.excluded_custom_audiences || []).map(a => a.name || a.id),
    placements: t.publisher_platforms ? t.publisher_platforms.join(', ') : 'automatic',
    advantageAudience: t.targeting_automation?.advantage_audience === 1,
  };
}

function metaCreative(c = {}) {
  const s = c.object_story_spec || {}, link = s.link_data || {}, video = s.video_data || {}, feed = c.asset_feed_spec || {};
  const format = feed.bodies || feed.titles ? 'flexible' : link.child_attachments ? 'carousel' : c.video_id || s.video_data ? 'video' : 'image';
  const url = c.link_url || link.link || video.call_to_action?.value?.link || feed.link_urls?.[0]?.website_url || null;
  return { format, headline: cut(c.title || link.name || video.title || feed.titles?.[0]?.text, 120),
    text: cut(c.body || link.message || video.message || feed.bodies?.[0]?.text),
    moreTexts: (feed.bodies || []).slice(1, 5).map(b => cut(b.text)), moreHeadlines: (feed.titles || []).slice(1, 5).map(t => cut(t.text, 120)),
    cards: (link.child_attachments || []).length || null,
    cta: c.call_to_action_type || link.call_to_action?.type || video.call_to_action?.type || null,
    link: url, urlTags: c.url_tags || null, catalog: !!(s.template_data || c.product_set_id || c.template_url_spec),
    tracked: /utm_/i.test(`${url || ''} ${c.url_tags || ''}`) };
}

// Ads with two weeks or more of spend: their first week against their last week (clicks per view, sales).
function fatigue(rows) {
  const by = new Map();
  for (const r of rows || []) { if (!by.has(r.ad_id)) by.set(r.ad_id, []); by.get(r.ad_id).push(r); }
  const sum = d => d.reduce((t, r) => ({ spend: t.spend + num(r.spend), impr: t.impr + num(r.impressions), clicks: t.clicks + num(r.inline_link_clicks), buys: t.buys + pick(r.actions, ...BUY) }),
    { spend: 0, impr: 0, clicks: 0, buys: 0 });
  const week = x => ({ spend: r2(x.spend), ctr: x.impr ? r2((x.clicks / x.impr) * 100) : 0, buys: x.buys });
  const out = [];
  for (const [id, d] of by) {
    if (d.length < 14) continue;
    d.sort((a, b) => String(a.date_start).localeCompare(String(b.date_start)));
    out.push({ id, ad: d[0].ad_name, days: d.length, first: week(sum(d.slice(0, 7))), last: week(sum(d.slice(-7))) });
  }
  return out;
}

export function summarizeMetaDeep(raw, currency = 'INR') {
  const ins = (k, id) => new Map((raw[k] || []).map(r => [r[id], r]));
  const ci = ins('campaignInsights', 'campaign_id'), si = ins('adsetInsights', 'adset_id'), ai = ins('adInsights', 'ad_id');
  const convName = new Map((raw.customConversions || []).map(c => [c.id, c]));
  const ads = (raw.ads || []).map(a => ({ id: a.id, name: a.name, adsetId: a.adset_id, status: a.effective_status, creative: metaCreative(a.creative), m: metaMetrics(ai.get(a.id)) }));
  const adsets = (raw.adsets || []).map(s => {
    const po = s.promoted_object || {}, cc = po.custom_conversion_id && convName.get(po.custom_conversion_id);
    return { id: s.id, name: s.name, campaignId: s.campaign_id, status: s.effective_status, goal: s.optimization_goal,
      event: cc ? `custom conversion "${cc.name}" (${cc.custom_event_type})` : po.custom_event_type || null,
      catalog: !!(po.product_set_id || po.product_catalog_id), customConversionId: po.custom_conversion_id || null, pixelId: po.pixel_id || cc?.pixel?.id || null,
      buysOn: cc ? cc.custom_event_type === 'PURCHASE' || /purchase|order|sale/i.test(cc.name) : po.custom_event_type === 'PURCHASE',
      budget: num(s.daily_budget || s.lifetime_budget) / 100 || null, budgetType: s.daily_budget ? 'daily' : s.lifetime_budget ? 'lifetime' : 'campaign',
      bidStrategy: s.bid_strategy || null, learning: s.learning_stage_info?.status || null, attribution: (s.attribution_spec || []).map(a => `${a.window_days}-day ${String(a.event_type).toLowerCase().replace('_through', '')}`).join(', ') || null,
      targeting: metaTargeting(s.targeting), m: metaMetrics(si.get(s.id)), ads: ads.filter(a => a.adsetId === s.id) };
  });
  const campaigns = (raw.campaigns || []).map(c => ({ id: c.id, name: c.name, objective: c.objective, status: c.effective_status,
    advantagePlus: c.smart_promotion_type === 'AUTOMATED_SHOPPING_ADS', bidStrategy: c.bid_strategy || null,
    budget: num(c.daily_budget || c.lifetime_budget) / 100 || null, budgetType: c.daily_budget ? 'daily' : c.lifetime_budget ? 'lifetime' : 'ad set',
    m: metaMetrics(ci.get(c.id)), adsets: adsets.filter(s => s.campaignId === c.id) }))
    .sort((a, b) => (b.m?.spend || 0) - (a.m?.spend || 0));
  const total = metaMetrics((raw.campaignInsights || []).reduce((t, r) => { // account total = sum of campaigns (spend, counts)
    t.spend += num(r.spend); t.impressions += num(r.impressions); t.inline_link_clicks += num(r.inline_link_clicks);
    for (const k of ['actions', 'action_values']) for (const a of r[k] || []) { const x = t[k].find(y => y.action_type === a.action_type); x ? (x.value = num(x.value) + num(a.value)) : t[k].push({ ...a }); }
    return t; }, { spend: 0, impressions: 0, inline_link_clicks: 0, actions: [], action_values: [] }));
  const ev = raw.events || {}, counts = {};
  for (const b of ev.all?.data || []) for (const d of b.data || []) counts[d.value] = (counts[d.value] || 0) + num(d.count);
  const events = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([name, count]) => {
    const s = { browser: 0, server: 0 };
    for (const b of ev.bySource?.[name]?.data || []) for (const d of b.data || []) { if (d.value === 'BROWSER') s.browser += num(d.count); if (d.value === 'SERVER') s.server += num(d.count); }
    return { name, count, ...(ev.bySource?.[name] ? s : {}) };
  });
  const seg = (k, key) => (raw[k] || []).map(r => ({ seg: key(r), ...metaMetrics(r) })).filter(x => x.spend > 0).sort((a, b) => b.spend - a.spend).slice(0, 30);
  const breakdowns = { placement: seg('byPlacement', r => `${r.publisher_platform || ''} ${String(r.platform_position || '').replace(/_/g, ' ')}`.trim()),
    ageGender: seg('byAgeGender', r => `${r.gender || ''} ${r.age || ''}`.trim()), device: seg('byDevice', r => String(r.impression_device || '').replace(/_/g, ' ')) };
  return { accountId: raw.accountId, currency, total, campaigns, breakdowns, fatigue: fatigue(raw.adDaily),
    audiences: (raw.audiences || []).map(a => ({ name: a.name, type: a.subtype, size: a.approximate_count_upper_bound > 0 ? `${num(a.approximate_count_lower_bound)}-${num(a.approximate_count_upper_bound)}` : null,
      retentionDays: a.retention_days || null, lookalike: a.lookalike_spec ? `${a.lookalike_spec.country || ''} ${Math.round(num(a.lookalike_spec.ratio) * 100)}%`.trim() : null,
      status: a.operation_status?.description || a.delivery_status?.description || null })),
    customConversions: (raw.customConversions || []).filter(c => !c.is_archived).map(c => ({ id: c.id, name: c.name, event: c.custom_event_type, lastFired: c.last_fired_time || null, pixelId: c.pixel?.id || null,
      rule: cut(typeof c.rule === 'string' ? c.rule : JSON.stringify(c.rule), 200) })),
    pixels: (raw.pixels || []).map(x => ({ id: x.id, name: x.name, lastFired: x.last_fired_time || null, created: x.creation_time || null, unavailable: !!x.is_unavailable })),
    media: media(raw), events, account: metaAccount(raw.account), daily: (raw.daily || []).map(d => ({ date: d.date_start, spend: r2(num(d.spend)) })),
    changes: metaChanges(raw.activities), unread: Object.keys(raw.errors || {}) };
}

// Meta's account status codes (Graph API ad account reference); money fields come in paise
const META_STATUS = { 1: 'active', 2: 'disabled', 3: 'unsettled (a payment failed)', 7: 'pending risk review', 8: 'pending settlement', 9: 'in grace period',
  100: 'pending closure', 101: 'closed', 201: 'any active', 202: 'any closed' };
function metaAccount(a) {
  if (!a) return null;
  const rs = v => (v == null || v === '' ? null : r2(num(v) / 100)), cap = rs(a.spend_cap) || null, spent = rs(a.amount_spent);
  return { status: META_STATUS[a.account_status] || String(a.account_status), active: Number(a.account_status) === 1, disableReason: a.disable_reason || null,
    balanceDue: rs(a.balance), spendCap: cap, spentTotal: spent, leftUnderCap: cap != null && spent != null ? r2(cap - spent) : null, prepay: a.is_prepay_account ?? null };
}
// the activity log, counted: who made changes (Meta shows the person's name as the advertiser sees it) and what kind
function metaChanges(list) {
  if (!list) return null;
  const count = f => Object.entries(list.reduce((t, x) => { const k = f(x) || 'unknown'; t[k] = (t[k] || 0) + 1; return t; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 8)
    .map(([k, n]) => ({ k, n }));
  return { total: list.length, byWho: count(x => x.actor_name), byType: count(x => x.event_type),
    budgetEdits: list.filter(x => /budget/i.test(x.event_type)).length, statusEdits: list.filter(x => /status|run_status/i.test(x.event_type)).length };
}

// The media library against what the ads use: how many images and videos, how many any ad in the window draws on.
function media(raw) {
  if (!raw.images && !raw.videos) return null;
  const usedImages = new Set(), usedVideos = new Set();
  for (const a of raw.ads || []) { const c = a.creative || {}, s = c.object_story_spec || {}, f = c.asset_feed_spec || {};
    for (const h of [c.image_hash, s.link_data?.image_hash, s.video_data?.image_hash, ...(s.link_data?.child_attachments || []).map(x => x.image_hash), ...(f.images || []).map(x => x.hash)]) if (h) usedImages.add(h);
    for (const v of [c.video_id, s.video_data?.video_id, ...(f.videos || []).map(x => x.video_id)]) if (v) usedVideos.add(String(v)); }
  const newest = l => l.map(x => x.created_time).filter(Boolean).sort().at(-1)?.slice(0, 10) || null;
  const images = raw.images || [], videos = raw.videos || [];
  return { images: images.length, videos: videos.length, imagesInAds: images.filter(i => usedImages.has(i.hash)).length,
    videosInAds: videos.filter(v => usedVideos.has(String(v.id))).length, newestImage: newest(images), newestVideo: newest(videos) };
}

// ---------- Google Ads ----------
const micros = v => num(v) / 1e6;
function gMetrics(m = {}) {
  const cost = r2(micros(m.costMicros)), conv = r2(num(m.conversions)), value = r2(num(m.conversionsValue));
  return { cost, impressions: num(m.impressions), clicks: num(m.clicks), conversions: conv, value, roas: cost ? r2(value / cost) : null, cpa: conv ? r2(cost / conv) : null };
}
const text = list => (list || []).map(x => x.text).filter(Boolean);

export function summarizeGoogleAdsDeep(raw) {
  const cust = raw.customer?.[0]?.customer || {}, geo = new Map((raw.geo || []).map(g => [g.geoTargetConstant.resourceName, g.geoTargetConstant.canonicalName || g.geoTargetConstant.name]));
  const lists = new Map((raw.userLists || []).map(u => [u.userList.resourceName || `user_list:${u.userList.id}`, u.userList.name]));
  const listName = rn => lists.get(rn) || [...lists.entries()].find(([k]) => String(rn).endsWith('/' + k.split(':').pop()))?.[1] || rn;
  const ads = (raw.ads || []).map(r => { const a = r.adGroupAd?.ad || {}, rsa = a.responsiveSearchAd || {}, rda = a.responsiveDisplayAd || {};
    return { id: a.id, adGroupId: r.adGroup?.id, type: a.type, status: r.adGroupAd?.status, approval: r.adGroupAd?.policySummary?.approvalStatus,
      headlines: [...text(rsa.headlines), ...text(rda.headlines), ...(rda.longHeadline?.text ? [rda.longHeadline.text] : [])].slice(0, 15),
      descriptions: [...text(rsa.descriptions), ...text(rda.descriptions)].slice(0, 5), link: a.finalUrls?.[0] || null, m: gMetrics(r.metrics) }; });
  const keywords = (raw.keywords || []).map(r => ({ adGroupId: r.adGroup?.id, text: r.adGroupCriterion?.keyword?.text, match: r.adGroupCriterion?.keyword?.matchType, m: gMetrics(r.metrics) }))
    .sort((a, b) => b.m.cost - a.m.cost);
  const agTarget = id => (raw.adGroupTargeting || []).filter(r => r.adGroup?.id === id).map(r => { const c = r.adGroupCriterion || {};
    return `${c.negative ? 'not ' : ''}${c.userList ? listName(c.userList.userList) : c.userInterest ? 'interest ' + c.userInterest.userInterestCategory.split('/').pop() : c.audience ? 'audience ' + c.audience.audience.split('/').pop() : c.ageRange ? c.ageRange.type : c.gender ? c.gender.type : c.type}`; });
  const adGroups = (raw.adGroups || []).map(r => ({ id: r.adGroup?.id, campaignId: r.campaign?.id, name: r.adGroup?.name, status: r.adGroup?.status, type: r.adGroup?.type,
    m: gMetrics(r.metrics), targeting: agTarget(r.adGroup?.id), ads: ads.filter(a => a.adGroupId === r.adGroup?.id), keywords: keywords.filter(k => k.adGroupId === r.adGroup?.id).slice(0, 20) }));
  const texts = id => (raw.assetGroupAssets || []).filter(r => r.assetGroup?.id === id).map(r => ({ field: r.assetGroupAsset?.fieldType, text: r.asset?.textAsset?.text })).slice(0, 20);
  const assetGroups = (raw.assetGroups || []).map(r => ({ id: r.assetGroup?.id, campaignId: r.campaign?.id, name: r.assetGroup?.name, status: r.assetGroup?.status,
    link: r.assetGroup?.finalUrls?.[0] || null, m: gMetrics(r.metrics), texts: texts(r.assetGroup?.id) }));
  const cTarget = id => { const rows = (raw.campaignTargeting || []).filter(r => r.campaign?.id === id).map(r => r.campaignCriterion || {}), out = { places: [], excludedPlaces: [], audiences: [], negativeKeywords: [], ages: [], genders: [] };
    for (const c of rows) {
      if (c.location) (c.negative ? out.excludedPlaces : out.places).push(geo.get(c.location.geoTargetConstant) || c.location.geoTargetConstant);
      else if (c.userList) out.audiences.push((c.negative ? 'not ' : '') + listName(c.userList.userList));
      else if (c.keyword && c.negative) out.negativeKeywords.push(c.keyword.text);
      else if (c.ageRange) out.ages.push((c.negative ? 'not ' : '') + c.ageRange.type);
      else if (c.gender) out.genders.push((c.negative ? 'not ' : '') + c.gender.type);
    }
    out.negativeKeywords = out.negativeKeywords.slice(0, 30); return out; };
  const serving = new Map((raw.status || []).map(r => [r.campaign?.id, { primary: r.campaign?.primaryStatus || null, why: r.campaign?.primaryStatusReasons || [] }]));
  const share3 = v => (v == null ? null : Math.round(num(v) * 100));
  const isBy = new Map((raw.impressionShare || []).map(r => [r.campaign?.id, { got: share3(r.metrics?.searchImpressionShare),
    lostBudget: share3(r.metrics?.searchBudgetLostImpressionShare), lostRank: share3(r.metrics?.searchRankLostImpressionShare) }]));
  const modeBy = new Map((raw.campaignLifecycle || []).map(r => [String(r.campaignLifecycleGoal?.campaign || '').split('/').pop(),
    r.campaignLifecycleGoal?.customerAcquisitionGoalSettings?.optimizationMode || null]));
  const campaigns = (raw.campaigns || []).map(r => { const c = r.campaign || {};
    return { id: c.id, name: c.name, type: c.advertisingChannelType, status: c.status, bidding: c.biddingStrategyType,
      serving: serving.get(c.id) || null, impressionShare: isBy.get(c.id) || null, newCustomerMode: modeBy.get(String(c.id)) || null,
      budget: r.campaignBudget?.amountMicros ? r2(micros(r.campaignBudget.amountMicros)) : null,
      targetRoas: c.targetRoas?.targetRoas || c.maximizeConversionValue?.targetRoas || null,
      targetCpa: c.targetCpa?.targetCpaMicros || c.maximizeConversions?.targetCpaMicros ? r2(micros(c.targetCpa?.targetCpaMicros || c.maximizeConversions?.targetCpaMicros)) : null,
      m: gMetrics(r.metrics), targeting: cTarget(c.id), adGroups: adGroups.filter(g => g.campaignId === c.id), assetGroups: assetGroups.filter(g => g.campaignId === c.id) }; })
    .sort((a, b) => b.m.cost - a.m.cost);
  const total = campaigns.reduce((t, c) => ({ cost: r2(t.cost + c.m.cost), conversions: r2(t.conversions + c.m.conversions), value: r2(t.value + c.m.value) }), { cost: 0, conversions: 0, value: 0 });
  const us = raw.urlSettings?.[0]?.customer, byId = (rows, k) => (rows || []).filter(r => r.campaign?.id === k);
  const urls = us || raw.campaignUrls ? { autoTagging: us ? us.autoTaggingEnabled === true : null, template: us?.trackingUrlTemplate || null, suffix: us?.finalUrlSuffix || null,
    campaigns: (raw.campaignUrls || []).map(r => ({ id: r.campaign?.id, template: r.campaign?.trackingUrlTemplate || null, suffix: r.campaign?.finalUrlSuffix || null,
      lower: [...byId(raw.adGroupUrls, r.campaign?.id).flatMap(g => [g.adGroup?.trackingUrlTemplate, g.adGroup?.finalUrlSuffix]),
        ...byId(raw.adUrls, r.campaign?.id).flatMap(a => [a.adGroupAd?.ad?.trackingUrlTemplate, a.adGroupAd?.ad?.finalUrlSuffix])].filter(Boolean).slice(0, 10) })) } : null;
  const ts = raw.tracking?.[0]?.customer?.conversionTrackingSetting;
  const tracking = ts ? { status: ts.conversionTrackingStatus || null, acceptedTerms: 'acceptedCustomerDataTerms' in ts ? ts.acceptedCustomerDataTerms === true : null,
    leadsEnhanced: ts.enhancedConversionsForLeadsEnabled === true, trackedIn: ts.googleAdsConversionCustomer?.split('/').pop() || null } : null;
  const lg = raw.lifecycle?.[0]?.customerLifecycleGoal?.customerAcquisitionGoalValueSettings;
  const ab = (raw.accountBudget || []).map(r => r.accountBudget || {}).find(b => b.status === 'APPROVED');
  const count = (l, f) => Object.entries((l || []).reduce((t, x) => { const k = f(x) || 'unknown'; t[k] = (t[k] || 0) + 1; return t; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => ({ k, n }));
  const extras = {
    autoApply: raw.autoApply ? raw.autoApply.map(r => r.recommendationSubscription || {}).filter(x => x.status === 'ENABLED').map(x => x.type) : null,
    newCustomerValue: lg ? { value: num(lg.value) || 0, highValue: num(lg.highLifetimeValue) || 0 } : null,
    accountBudget: ab ? { limit: ab.approvedSpendingLimitMicros ? r2(micros(ab.approvedSpendingLimitMicros)) : null, limitType: ab.approvedSpendingLimitType || null,
      served: r2(micros(ab.amountServedMicros)), ends: ab.approvedEndDateTime || null } : null,
    access: raw.access ? count(raw.access, x => `${x.domain} (${String(x.role || '').toLowerCase()})`) : null,
    changes: raw.changes ? { total: raw.changes.length, byWho: count(raw.changes, x => x.by), byType: count(raw.changes, x => x.type),
      byTool: count(raw.changes, x => x.client) } : null };
  return { customerId: raw.customerId, account: cust.descriptiveName || null, tracking, urls, ...extras, currency: cust.currencyCode || 'INR', total: { ...total, cpa: total.conversions ? r2(total.cost / total.conversions) : null },
    campaigns, keywordsNoSales: keywords.filter(k => !k.m.conversions).slice(0, 10),
    searchTerms: (raw.searchTerms || []).map(r => ({ term: r.searchTermView?.searchTerm, status: r.searchTermView?.status || null, campaignId: r.campaign?.id, m: gMetrics(r.metrics) }))
      .filter(t => t.term).sort((a, b) => b.m.cost - a.m.cost).slice(0, 100),
    products: (raw.products || []).map(r => ({ id: r.segments?.productItemId, title: cut(r.segments?.productTitle, 120), type: r.campaign?.advertisingChannelType || null, m: gMetrics(r.metrics) }))
      .filter(p => p.id || p.title).sort((a, b) => b.m.cost - a.m.cost).slice(0, 100),
    audiences: (raw.userLists || []).map(u => ({ name: u.userList.name, type: u.userList.type, sizeSearch: u.userList.sizeForSearch ?? null, sizeDisplay: u.userList.sizeForDisplay ?? null,
      open: u.userList.membershipStatus === 'OPEN', days: u.userList.membershipLifeSpan ?? null })),
    unread: Object.keys(raw.errors || {}) };
}

// ---------- Google Analytics ----------
// For the reviewer: what the site saw per source / medium and landing page, beside what Meta and Google Ads claim.
export function summarizeGa4Deep(raw) {
  const rows = rep => (rep?.rows || []).map(r => ({ key: r.dimensionValues?.[0]?.value, sessions: num(r.metricValues?.[0]?.value),
    purchases: num(r.metricValues?.[1]?.value), revenue: r2(num(r.metricValues?.[2]?.value)) })).slice(0, 50);
  const one = rep => (rep?.rows || []).map(r => ({ key: r.dimensionValues?.[0]?.value, n: num(r.metricValues?.[0]?.value) }));
  const events = raw.events ? one(raw.events).slice(0, 60) : null, ev = Object.fromEntries((events || []).map(e => [e.key, e.n]));
  const FUNNEL = ['page_view', 'view_item', 'add_to_cart', 'begin_checkout', 'add_shipping_info', 'add_payment_info', 'purchase'];
  // order IDs with more than one purchase event; "(not set)" is a purchase with no order ID at all
  const ids = raw.purchaseIds ? one(raw.purchaseIds) : null, real = (ids || []).filter(x => x.key && x.key !== '(not set)');
  const purchaseIds = ids ? { orders: real.length, countedTwice: real.filter(x => x.n > 1).length, extraEvents: real.reduce((t, x) => t + Math.max(0, x.n - 1), 0),
    noOrderId: (ids.find(x => x.key === '(not set)') || {}).n || 0, capped: num(raw.purchaseIds.rowCount) > real.length + 1,
    worst: real.filter(x => x.n > 1).slice(0, 3).map(x => x.n) } : null;
  return { propertyId: raw.property, bySource: rows(raw.bySource), byLanding: rows(raw.byLanding), byDevice: rows(raw.byDevice), events,
    funnel: events ? Object.fromEntries(FUNNEL.map(k => [k, ev[k] || 0])) : null, purchaseIds, unread: Object.keys(raw.errors || {}) };
}

// ---------- UTMs ----------
// Which of the six pieces a link's tracking tags carry. Ad set, ad and placement must be Meta's / Google's own fill-in tags
// ({{adset.name}}, {adgroupid}…), since a typed name is only right for the one ad it was typed for.
const META_PIECES = { source: /(^|[?&])utm_source=[^&]/i, medium: /(^|[?&])utm_medium=[^&]/i, campaign: /\{\{campaign\.(name|id)\}\}|(^|[?&])utm_campaign=[^&]/i,
  'ad set': /\{\{adset\.(name|id)\}\}/i, ad: /\{\{ad\.(name|id)\}\}/i, placement: /\{\{(placement|site_source_name)\}\}/i };
const GOOGLE_PIECES = { source: /(^|[?&])utm_source=[^&]/i, medium: /(^|[?&])utm_medium=[^&]/i, campaign: /\{campaignid\}|(^|[?&])utm_campaign=[^&]/i,
  'ad group': /\{adgroupid\}/i, ad: /\{creative\}/i, placement: /\{(placement|network)\}/i };
const queryOf = u => { try { return new URL(u).search.slice(1); } catch { return String(u || '').split('?')[1] || ''; } };
export const missingPieces = (tags, pieces) => Object.entries(pieces).filter(([, re]) => !re.test('&' + tags)).map(([k]) => k);
const GOOGLE_CATALOG = /SHOPPING|PERFORMANCE_MAX/;
export function googleTags(gd, c) { const u = gd.urls || {}, x = (u.campaigns || []).find(y => y.id === c.id) || {};
  return [u.template, u.suffix, x.template, x.suffix, ...(x.lower || [])].filter(Boolean).map(s => s.replace(/^[^?]*\?/, s.includes('{lpurl}') ? '' : '$&')).join('&'); }

// The links a buyer would land on from the biggest live ads, with Meta's and Google's fill-in tags filled with the real names,
// for runner/utm-live.js to open on the test phone. productUrl stands in for catalog ads (their link comes from the catalog).
export function utmTestLinks(md, gd, productUrl, home, t0 = Date.now()) {
  const out = [];
  if (md?.campaigns) {
    const ads = md.campaigns.flatMap(c => c.adsets.flatMap(s => s.ads.map(a => ({ ...a, campaign: c, adset: s })))).filter(a => a.m?.spend > 0)
      .sort((a, b) => b.m.spend - a.m.spend);
    const pick = [...ads.filter(a => !(a.creative.catalog || a.adset.catalog)).slice(0, 4), ...ads.filter(a => a.creative.catalog || a.adset.catalog).slice(0, 2)];
    for (const a of pick) {
      const catalog = a.creative.catalog || a.adset.catalog, base = !catalog && /^https?:/.test(a.creative.link || '') ? a.creative.link : productUrl || home;
      const fill = { 'campaign.name': a.campaign.name, 'campaign.id': a.campaign.id, 'adset.name': a.adset.name, 'adset.id': a.adset.id, 'ad.name': a.name, 'ad.id': a.id,
        placement: 'Instagram_Feed', site_source_name: 'ig' };
      const tags = String(a.creative.urlTags || '').replace(/\{\{([\w.]+)\}\}/g, (m, k) => encodeURIComponent(fill[k] ?? 'x'));
      if (!base) continue;
      const u = new URL(base); for (const [k, v] of new URLSearchParams(tags)) u.searchParams.set(k, v); u.searchParams.set('fbclid', 'LFTEST_fbclid_' + t0);
      out.push({ platform: 'Meta', label: a.name, catalog, url: u.toString(), click: 'fbclid' });
    }
  }
  if (gd?.campaigns) for (const c of gd.campaigns.filter(c => c.m.cost > 0).slice(0, 4)) {
    const land = c.adGroups.flatMap(g => g.ads).find(a => a.link)?.link || c.assetGroups.find(g => g.link)?.link || (GOOGLE_CATALOG.test(c.type) ? productUrl : null) || home;
    if (!land) continue;
    const u = gd.urls || {}, x = (u.campaigns || []).find(y => y.id === c.id) || {}, adGroup = c.adGroups[0], ad = adGroup?.ads?.[0];
    const fill = { campaignid: c.id, adgroupid: adGroup?.id || '0', creative: ad?.id || '0', placement: '', network: 'g', keyword: 'test', matchtype: 'e', device: 'm' };
    const vt = s => String(s || '').replace(/\{(\w+)\}/g, (m, k) => k === 'lpurl' || k === 'escapedlpurl' || k === 'unescapedlpurl' ? m : encodeURIComponent(fill[k] ?? 'x'));
    let url = land; const suffix = vt(x.suffix || u.suffix);
    if (suffix) url += (url.includes('?') ? '&' : '?') + suffix;
    const tpl = vt(x.template || u.template);
    // {lpurl} is the landing link itself at the start of a template, and URL-encoded inside another address
    if (tpl && /\{(escaped|unescaped)?lpurl\}/.test(tpl)) url = tpl.replace('{unescapedlpurl}', url).replace('{escapedlpurl}', encodeURIComponent(url))
      .replace('{lpurl}', tpl.startsWith('{lpurl}') ? url : encodeURIComponent(url));
    const g = new URL(url); if (u.autoTagging !== false) g.searchParams.set('gclid', 'LFTEST_gclid_' + t0);
    out.push({ platform: 'Google', label: c.name, catalog: GOOGLE_CATALOG.test(c.type), url: g.toString(), click: u.autoTagging !== false ? 'gclid' : null });
  }
  return out;
}

// ---------- leaks ----------
// Thresholds are deliberately cautious: a leak needs real money behind it, not one quiet ad.
const share = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);
const top = (list, k = 3) => list.slice(0, k);

export function settleDeep(out, works, { metaDeep: md, gadsDeep: gd, ga4Deep, utmLive, founder, window, domain }) {
  const base = { window, from: 'connected accounts' };
  if (md?.total?.spend) {
    const spend = md.total.spend, cpa = md.total.cpa, cur = md.currency;
    const adsets = md.campaigns.flatMap(c => c.adsets.map(s => ({ ...s, campaign: c.name, advantagePlus: c.advantagePlus }))).filter(s => s.m?.spend > 0);
    const ads = adsets.flatMap(s => s.ads.map(a => ({ ...a, adset: s.name }))).filter(a => a.m?.spend > 0).sort((a, b) => b.m.spend - a.m.spend);

    // ads that spent well past a normal sale's cost and sold nothing
    const bar = cpa ? Math.max(2 * cpa, 1000) : 2000, dry = ads.filter(a => !a.m.purchases && a.m.spend >= bar), drySpend = dry.reduce((t, a) => t + a.m.spend, 0);
    if (dry.length && share(drySpend, spend) >= 10)
      out.push({ id: 'meta_ads_spend_no_sales', sev: share(drySpend, spend) >= 25 ? 'high' : 'medium', proof: 'proven', service: 'New customer orders and CAC', stop: 0,
        facts: { ...base, currency: cur, ads: dry.length, spend: Math.round(drySpend), share: share(drySpend, spend), accountCpa: cpa, bar: Math.round(bar),
          top: top(dry).map(a => ({ ad: a.name, adset: a.adset, spend: Math.round(a.m.spend), clicks: a.m.linkClicks, addToCart: a.m.addToCart })) } });

    // ad sets told to chase something other than a purchase
    const off = adsets.filter(s => !s.buysOn && !s.advantagePlus), offSpend = off.reduce((t, s) => t + s.m.spend, 0);
    if (off.length && share(offSpend, spend) >= 15)
      out.push({ id: 'meta_spend_not_buying', sev: share(offSpend, spend) >= 30 ? 'medium' : 'low', proof: 'proven', service: 'New customer orders and CAC', stop: 0,
        facts: { ...base, currency: cur, adsets: off.length, spend: Math.round(offSpend), share: share(offSpend, spend),
          top: top(off.sort((a, b) => b.m.spend - a.m.spend)).map(s => ({ adset: s.name, goal: s.goal, event: s.event, spend: Math.round(s.m.spend) })) } });

    // links with no UTM: Google Analytics can't tell this traffic came from Meta
    const bare = ads.filter(a => a.creative.link && !a.creative.tracked), bareSpend = bare.reduce((t, a) => t + a.m.spend, 0);
    if (bare.length && share(bareSpend, spend) >= 20)
      out.push({ id: 'meta_links_untagged', sev: 'medium', proof: 'proven', service: 'tracking', stop: 0,
        facts: { ...base, ads: bare.length, of: ads.length, share: share(bareSpend, spend), examples: top(bare).map(a => a.name) } });

    // links tagged, but without all six pieces (source, medium, campaign, ad set, ad, placement), catalog ads counted apart
    const tagged = ads.filter(a => a.creative.tracked).map(a => ({ ...a, catalog: a.creative.catalog || adsets.find(s => s.id === a.adsetId)?.catalog,
      missing: missingPieces(`${a.creative.urlTags || ''}&${queryOf(a.creative.link)}`, META_PIECES) })).filter(a => a.missing.length);
    const tagSpend = tagged.reduce((t, a) => t + a.m.spend, 0);
    if (tagged.length && share(tagSpend, spend) >= 20) {
      const count = {}; for (const a of tagged) for (const k of a.missing) count[k] = (count[k] || 0) + 1;
      out.push({ id: 'meta_utms_incomplete', sev: 'medium', proof: 'proven', service: 'tracking', stop: 0,
        facts: { ...base, ads: tagged.length, of: ads.length, share: share(tagSpend, spend), missing: count,
          catalog: { ads: tagged.filter(a => a.catalog).length, of: ads.filter(a => a.creative.catalog || adsets.find(s => s.id === a.adsetId)?.catalog).length },
          top: top(tagged).map(a => ({ ad: a.name, catalog: !!a.catalog, missing: a.missing })) } });
    }

    // iPhone sales cost far more than Android ones: a hint (never proof) that iPhone sales go unseen after "Ask App Not to Track"
    const dev = md.breakdowns?.device || [], sum = re => dev.filter(x => re.test(x.seg)).reduce((t, x) => ({ spend: t.spend + x.spend, buys: t.buys + (x.purchases || 0) }), { spend: 0, buys: 0 });
    const ios = sum(/iphone|ipad/i), andr = sum(/android/i);
    if (ios.buys && andr.buys && share(ios.spend, spend) >= 15 && ios.spend / ios.buys >= 2 * (andr.spend / andr.buys))
      out.push({ id: 'meta_iphone_sales_unseen', sev: 'medium', proof: 'partly', service: 'tracking', stop: 0,
        facts: { ...base, currency: cur, iphone: { spend: Math.round(ios.spend), buys: ios.buys, cpa: Math.round(ios.spend / ios.buys) },
          android: { spend: Math.round(andr.spend), buys: andr.buys, cpa: Math.round(andr.spend / andr.buys) }, share: share(ios.spend, spend) } });

    // new-customer ad sets that don't keep past buyers out, when a buyer audience exists
    const buyers = md.audiences.filter(a => /purchas|buyer|customer|order/i.test(a.name));
    const open = adsets.filter(s => !s.advantagePlus && !s.targeting.audiences.length && !s.targeting.excludedAudiences.length), openSpend = open.reduce((t, s) => t + s.m.spend, 0);
    if (buyers.length && open.length && share(openSpend, spend) >= 20)
      out.push({ id: 'meta_buyers_not_excluded', sev: 'medium', proof: 'proven-partial', service: 'New customer orders and CAC', stop: 0,
        facts: { ...base, adsets: open.length, share: share(openSpend, spend), buyerAudiences: top(buyers).map(a => a.name), examples: top(open).map(s => s.name) } });

    // placements, ages or devices that took real money and sold nothing (one breakdown: the worst one)
    if (md.total.purchases && md.breakdowns) {
      const KIND = { placement: 'placements', ageGender: 'age and gender groups', device: 'devices' };
      const worst = Object.entries(md.breakdowns).map(([k, l]) => { const dry = l.filter(x => !x.purchases && x.spend >= Math.max(bar, spend * 0.03));
        return { k, dry, spend: dry.reduce((t, x) => t + x.spend, 0) }; }).sort((a, b) => b.spend - a.spend)[0];
      if (worst?.dry.length && share(worst.spend, spend) >= 10)
        out.push({ id: 'meta_segments_no_sales', sev: share(worst.spend, spend) >= 25 ? 'high' : 'medium', proof: 'proven', service: 'New customer orders and CAC', stop: 0,
          facts: { ...base, currency: cur, kind: KIND[worst.k], spend: Math.round(worst.spend), share: share(worst.spend, spend),
            top: top(worst.dry).map(x => ({ seg: x.seg, spend: Math.round(x.spend), clicks: x.linkClicks })) } });
    }

    // ads wearing out: clicks per view down by 40%+ from their first week, and sales costing more (or none) in the last week
    const costPer = w => (w.buys ? w.spend / w.buys : Infinity);
    const tired = (md.fatigue || []).filter(a => a.first.ctr > 0 && a.last.ctr <= a.first.ctr * 0.6 && a.last.spend >= Math.max(cpa || 0, 1000)
      && (a.first.buys > 0 && (!a.last.buys || costPer(a.last) > 1.5 * costPer(a.first)))).sort((a, b) => b.last.spend - a.last.spend);
    if (tired.length)
      out.push({ id: 'meta_ads_wearing_out', sev: 'medium', proof: 'proven', service: 'New customer orders and CAC', stop: 0,
        facts: { ...base, currency: cur, ads: tired.length, spend: Math.round(tired.reduce((t, a) => t + a.last.spend, 0)),
          top: top(tired).map(a => ({ ad: a.ad, ctrFirst: a.first.ctr, ctrLast: a.last.ctr, buysFirst: a.first.buys, buysLast: a.last.buys, spendLast: Math.round(a.last.spend) })) } });

    // Ad sets optimising for a custom conversion or a pixel that has gone quiet: Meta is steering spend by a signal that
    // no longer arrives. Only a last-heard time we actually read counts; a missing one is never treated as silence.
    const end = Date.parse(`${window?.to || new Date().toISOString().slice(0, 10)}T23:59:59Z`), quiet = t => { const x = when(t); return x != null && x < end - 7 * 864e5; };
    const daysQuiet = t => Math.round((end - when(t)) / 864e5);
    const deadCc = (md.customConversions || []).filter(c => quiet(c.lastFired));
    if (deadCc.length) {
      const users = adsets.filter(s => deadCc.some(c => c.id === s.customConversionId)), useSpend = users.reduce((t, s) => t + s.m.spend, 0);
      out.push({ id: 'meta_custom_conversion_dead', sev: users.length ? 'high' : 'low', proof: 'proven', service: 'tracking', stop: 0,
        facts: { ...base, currency: cur, conversions: deadCc.length, adsets: users.length, spend: Math.round(useSpend), share: share(useSpend, spend),
          top: top(deadCc.sort((a, b) => adsets.filter(s => s.customConversionId === b.id).length - adsets.filter(s => s.customConversionId === a.id).length))
            .map(c => ({ conversion: c.name, lastFired: String(c.lastFired).slice(0, 10), daysQuiet: daysQuiet(c.lastFired), adsets: adsets.filter(s => s.customConversionId === c.id).map(s => s.name).slice(0, 3) })) } });
    }
    const px = md.pixels || [], deadPx = px.filter(x => quiet(x.lastFired));
    if (deadPx.length) {
      const users = adsets.filter(s => deadPx.some(x => x.id === s.pixelId)), useSpend = users.reduce((t, s) => t + s.m.spend, 0);
      if (users.length || px.length > 1)
        out.push({ id: 'meta_pixels_unused', sev: users.length ? 'high' : 'low', proof: 'proven', service: 'tracking', stop: 0,
          facts: { ...base, currency: cur, pixels: px.length, quiet: deadPx.length, adsets: users.length, spend: Math.round(useSpend), share: share(useSpend, spend),
            top: top(deadPx).map(x => ({ pixel: x.name || x.id, id: x.id, lastFired: String(x.lastFired).slice(0, 10), daysQuiet: daysQuiet(x.lastFired), adsets: users.filter(s => s.pixelId === x.id).map(s => s.name).slice(0, 3) })) } });
    }

    // ad sets stuck in "Learning limited": too few results a week for Meta to settle, usually too many sets or too little budget each
    const stuck = adsets.filter(s => s.learning === 'FAIL'), stuckSpend = stuck.reduce((t, s) => t + s.m.spend, 0);
    if (stuck.length && share(stuckSpend, spend) >= 20)
      out.push({ id: 'meta_learning_limited', sev: share(stuckSpend, spend) >= 40 ? 'medium' : 'low', proof: 'proven', service: 'New customer orders and CAC', stop: 0,
        facts: { ...base, currency: cur, adsets: stuck.length, of: adsets.length, spend: Math.round(stuckSpend), share: share(stuckSpend, spend),
          top: top(stuck.sort((a, b) => b.m.spend - a.m.spend)).map(s => ({ adset: s.name, spend: Math.round(s.m.spend), purchases: s.m.purchases || 0 })) } });

    // the pixel hears purchases but not the steps before them
    const ev = Object.fromEntries(md.events.map(e => [e.name, e.count]));
    if (ev.Purchase && (!ev.AddToCart || !ev.InitiateCheckout))
      out.push({ id: 'meta_funnel_steps_missing', sev: 'medium', proof: 'proven', service: 'tracking', stop: 2,
        facts: { ...base, purchase: ev.Purchase, addToCart: ev.AddToCart || 0, checkout: ev.InitiateCheckout || 0 } });
    else if (ev.Purchase && ev.AddToCart && ev.InitiateCheckout) works.push({ id: 'meta_funnel_heard', events: md.events.slice(0, 6) });
  }

  // the Meta account can't run ads right now (disabled, a failed payment, under review)
  if (md?.account && !md.account.active)
    out.push({ id: 'meta_account_not_active', sev: 'high', proof: 'proven', service: 'New customer orders and CAC', stop: 0,
      facts: { ...base, status: md.account.status, balanceDue: md.account.balanceDue, currency: md?.currency } });

  if (gd?.total?.cost) {
    const cost = gd.total.cost, cur = gd.currency;
    // Google changes bids, keywords or budgets on its own: nobody approves each change
    if (gd.autoApply?.length)
      out.push({ id: 'google_auto_apply_on', sev: 'medium', proof: 'proven', service: 'New customer orders and CAC', stop: 0,
        facts: { ...base, currency: cur, spend: Math.round(cost), types: gd.autoApply.slice(0, 8), applied: (gd.changes?.byTool || []).find(x => /RECOMMENDATION/i.test(x.k))?.n || 0 } });
    // the new-customer bonus is added to sale values in campaigns that use it, so reported value and ROAS run above what was paid
    const bonusCampaigns = gd.campaigns.filter(c => c.m.cost > 0 && c.newCustomerMode && c.newCustomerMode !== 'TARGET_ALL_EQUALLY');
    if (gd.newCustomerValue?.value > 0 && bonusCampaigns.length)
      out.push({ id: 'google_new_customer_bonus', sev: 'medium', proof: 'proven', service: 'tracking', stop: 0,
        facts: { ...base, currency: cur, bonus: gd.newCustomerValue.value, campaigns: bonusCampaigns.length,
          spend: Math.round(bonusCampaigns.reduce((t, c) => t + c.m.cost, 0)), top: top(bonusCampaigns).map(c => ({ campaign: c.name, mode: c.newCustomerMode })) } });
    // a monthly-invoice budget about to run out: every campaign stops when it does
    const b = gd.accountBudget;
    if (b?.limit && b.served >= b.limit * 0.9)
      out.push({ id: 'google_budget_nearly_used', sev: 'high', proof: 'proven', service: 'New customer orders and CAC', stop: 0,
        facts: { ...base, currency: cur, limit: b.limit, served: b.served, left: r2(b.limit - b.served), ends: b.ends } });
    const dry = gd.campaigns.filter(c => c.m.cost > 0 && !c.m.conversions), drySpend = dry.reduce((t, c) => t + c.m.cost, 0);
    if (dry.length && share(drySpend, cost) >= 20)
      out.push({ id: 'google_campaigns_no_sales', sev: share(drySpend, cost) >= 40 ? 'high' : 'medium', proof: 'proven', service: 'New customer orders and CAC', stop: 0,
        facts: { ...base, currency: cur, campaigns: dry.length, spend: Math.round(drySpend), share: share(drySpend, cost),
          top: top(dry).map(c => ({ campaign: c.name, type: c.type, spend: Math.round(c.m.cost), clicks: c.m.clicks })) } });
    const bar = gd.total.cpa ? Math.max(2 * gd.total.cpa, 1000) : 2000, kw = gd.keywordsNoSales.filter(k => k.m.cost >= bar);
    if (kw.length)
      out.push({ id: 'google_keywords_no_sales', sev: 'medium', proof: 'proven', service: 'New customer orders and CAC', stop: 0,
        facts: { ...base, currency: cur, keywords: kw.length, spend: Math.round(kw.reduce((t, k) => t + k.m.cost, 0)),
          top: top(kw, 5).map(k => ({ keyword: k.text, match: k.match, spend: Math.round(k.m.cost), clicks: k.m.clicks })) } });
    const terms = (gd.searchTerms || []).filter(t => !t.m.conversions && t.m.cost >= bar);
    if (terms.length && share(terms.reduce((t, x) => t + x.m.cost, 0), cost) >= 5)
      out.push({ id: 'google_search_terms_no_sales', sev: 'medium', proof: 'proven', service: 'New customer orders and CAC', stop: 0,
        facts: { ...base, currency: cur, terms: terms.length, spend: Math.round(terms.reduce((t, x) => t + x.m.cost, 0)),
          top: top(terms, 5).map(t => ({ term: t.term, spend: Math.round(t.m.cost), clicks: t.m.clicks })) } });
    // enhanced conversions can't be on: the account hasn't accepted Google's customer data terms (needed to switch them on).
    // When conversions are tracked in a manager account, the setting lives there and we say nothing.
    const t = gd.tracking;
    if (t && t.acceptedTerms === false && (!t.trackedIn || t.trackedIn === String(gd.customerId)) && t.status !== 'NOT_CONVERSION_TRACKED')
      out.push({ id: 'google_no_enhanced_conversions', sev: 'medium', proof: 'proven', service: 'tracking', stop: 2,
        facts: { ...base, currency: cur, spend: Math.round(cost), status: t.status, leadsEnhanced: t.leadsEnhanced } });
    // auto-tagging off: no gclid on the click, so Google Ads and GA4 can't tie a sale to the ad
    if (gd.urls?.autoTagging === false)
      out.push({ id: 'google_autotagging_off', sev: 'high', proof: 'proven', service: 'tracking', stop: 0, facts: { ...base, currency: cur, spend: Math.round(cost) } });
    // tracking tags without all six pieces, Shopping and Performance Max counted apart
    if (gd.urls) {
      const gm = gd.campaigns.filter(c => c.m.cost > 0).map(c => ({ ...c, catalog: GOOGLE_CATALOG.test(c.type), missing: missingPieces(googleTags(gd, c), GOOGLE_PIECES) })).filter(c => c.missing.length);
      const gSpend = gm.reduce((t, c) => t + c.m.cost, 0);
      if (gm.length && share(gSpend, cost) >= 20) {
        const count = {}; for (const c of gm) for (const k of c.missing) count[k] = (count[k] || 0) + 1;
        out.push({ id: 'google_utms_incomplete', sev: gd.urls.autoTagging === false ? 'medium' : 'low', proof: 'proven', service: 'tracking', stop: 0,
          facts: { ...base, campaigns: gm.length, share: share(gSpend, cost), missing: count, catalog: gm.filter(c => c.catalog).length, autoTagging: gd.urls.autoTagging,
            top: top(gm).map(c => ({ campaign: c.name, type: c.type, missing: c.missing })) } });
      }
    }
    // Google Ads claims clearly more sales than GA4 saw arrive from Google ads (google / cpc), same dates.
    // Some gap is normal (Google Ads credits views and other devices; GA4 credits the last visit), so: 25%+ more AND 10+ sales apart.
    // The numbers are proven; what the gap means is not, hence 'partly'.
    const cpc = ga4Deep?.bySource?.find(r => /^google \/ cpc$/i.test(r.key || ''));
    if (cpc && gd.total.conversions >= 10 && gd.total.conversions >= 1.25 * cpc.purchases && gd.total.conversions - cpc.purchases >= 10)
      out.push({ id: 'google_claims_more_than_ga4', sev: gd.total.conversions >= 2 * cpc.purchases ? 'high' : 'medium', proof: 'partly', service: 'tracking', stop: 0,
        facts: { ...base, currency: cur, adsSales: r2(gd.total.conversions), adsValue: Math.round(gd.total.value), ga4Sales: cpc.purchases, ga4Value: Math.round(cpc.revenue),
          extra: Math.round(gd.total.conversions - cpc.purchases), spend: Math.round(cost) } });
    // Search spend goes almost all to people already typing the store's own name: they may have come anyway, and search finds no new buyers.
    const brand = String(domain || '').replace(/^www\./, '').split('.')[0].toLowerCase();
    const st = (gd.searchTerms || []).filter(t => t.m.cost > 0), stSpend = st.reduce((t, x) => t + x.m.cost, 0);
    if (brand.length >= 4 && stSpend >= 2000) {
      const own = st.filter(t => String(t.term).toLowerCase().replace(/\s+/g, '').includes(brand)), ownSpend = own.reduce((t, x) => t + x.m.cost, 0);
      if (share(ownSpend, stSpend) >= 80)
        out.push({ id: 'google_search_brand_only', sev: share(ownSpend, cost) >= 25 ? 'medium' : 'low', proof: 'proven', service: 'New customer orders and CAC', stop: 0,
          facts: { ...base, currency: cur, brand, share: share(ownSpend, stSpend), spend: Math.round(ownSpend), ofGoogle: share(ownSpend, cost),
            sales: r2(own.reduce((t, x) => t + x.m.conversions, 0)), top: top(own, 4).map(t => ({ term: t.term, spend: Math.round(t.m.cost) })) } });
    }
    const prods = (gd.products || []).filter(p => !p.m.conversions && p.m.cost >= bar), prodSpend = prods.reduce((t, p) => t + p.m.cost, 0);
    if (prods.length && share(prodSpend, cost) >= 10)
      out.push({ id: 'google_products_no_sales', sev: share(prodSpend, cost) >= 25 ? 'high' : 'medium', proof: 'proven', service: 'New customer orders and CAC', stop: 0,
        facts: { ...base, currency: cur, products: prods.length, spend: Math.round(prodSpend), share: share(prodSpend, cost),
          top: top(prods).map(p => ({ product: p.title || p.id, spend: Math.round(p.m.cost), clicks: p.m.clicks })) } });
  }

  // GA4 counts some orders more than once: Google bidding and the founder's dashboard both see extra sales
  const pi = ga4Deep?.purchaseIds;
  if (pi?.orders >= 20 && share(pi.countedTwice, pi.orders) >= 5)
    out.push({ id: 'ga4_purchase_counted_twice', sev: share(pi.countedTwice, pi.orders) >= 15 ? 'high' : 'medium', proof: 'proven', service: 'tracking', stop: 1,
      facts: { ...base, orders: pi.orders, countedTwice: pi.countedTwice, share: share(pi.countedTwice, pi.orders), extraEvents: pi.extraEvents, worst: pi.worst } });

  // the founder told us their daily ad cap; Meta alone went over it (Google's daily spend isn't read, so this can only under-count)
  const cap = Number(founder?.dailyCap);
  if (cap > 0 && md?.daily?.length) {
    const over = md.daily.filter(d => d.spend > cap * 1.05).sort((a, b) => b.spend - a.spend);
    if (over.length)
      out.push({ id: 'spend_over_founder_cap', sev: over.length >= 3 ? 'high' : 'medium', proof: 'proven', service: 'New customer orders and CAC', stop: 0,
        facts: { ...base, currency: md.currency, cap, days: over.length, of: md.daily.length, worst: top(over).map(d => ({ date: d.date, spend: Math.round(d.spend) })), metaOnly: true } });
  }

  // links opened on our test phone: the tags or the click ID didn't survive to the page (a redirect dropped them)
  const lost = (utmLive?.results || []).filter(r => !r.error && (r.lost.length || r.clickKept === false));
  if (lost.length)
    out.push({ id: 'utm_lost_on_landing', sev: 'high', proof: 'proven', service: 'tracking', stop: 0,
      facts: { ...base, tested: utmLive.results.filter(r => !r.error).length, broken: lost.length, ranAt: utmLive.ranAt,
        top: top(lost).map(r => ({ platform: r.platform, ad: r.label, catalog: !!r.catalog, lost: [...r.lost, ...(r.clickKept === false ? [r.click] : [])], landed: r.final })) } });
  else if (utmLive?.results?.some(r => !r.error)) works.push({ id: 'utm_survive_landing', tested: utmLive.results.filter(r => !r.error).length });
}
