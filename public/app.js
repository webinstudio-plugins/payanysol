(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const SOL = 'So11111111111111111111111111111111111111112';
  const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  const SAMPLE = 'vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg';
  const currencies = ['krw','usd','eur','gbp','jpy','php','myr','ngn','cad','aud','sgd','inr'];
  // Names keep the controls identifiable while their live catalog is loading.
  const presetLabels = [
    ['seoul-cafe','Seoul Roasters','KR'], ['london-bakery','Borough Bakehouse','UK'],
    ['manila-surf','Siargao Surf','PH'], ['berlin-studio','Kreuzberg Vinyl','DE'],
    ['kl-ramen','Bangsar Noodle','MY'], ['lagos-hub','Yaba Co-Work','NG'],
  ];
  const tokens = [
    ['SOL','≋','#362d4a'],['USDC','$','#2775ca'],['USDT','₮','#20816a'],
    ['JUP','≋','#3e7663'],['BONK','B','#b45b24'],['JitoSOL','J','#426b87'],
    ['mSOL','m','#15756b'],['WIF','W','#976d52'],['PYTH','P','#65588e'],['RAY','R','#4359a4'],
  ];
  const tokenDisplay = new Map(tokens.map(([symbol,mark,color]) => [symbol.toUpperCase(), {mark,color}]));
  const requests = new Map();
  const sources = new Map();
  const coverage = new Map();
  const initial = new URLSearchParams(location.search);
  let rates, bill, quote, posQuote, wallet, provider, sampleWallet = false;
  let mint = initial.get('mint') || SOL, direct = false, mode = 'checkout';
  let walletAddress = '', walletError = false, catalogBusy = false, catalogError = false;
  let selectedUri = '', formTimer, toastTimer, startupError = '', initialized = false;
  let posBill, posStarted = false;
  const money = (n, min = 0, max = 6) => Number(n).toLocaleString('en-US', {minimumFractionDigits:min, maximumFractionDigits:max});
  const usable = n => typeof n === 'number' && Number.isFinite(n);
  const short = s => s.slice(0,5) + '…' + s.slice(-4);
  const usdcText = n => usable(n) ? money(n,2,6) + ' USDC' : '—';
  const infoFor = code => rates?.fiatRates.find(f => f.code === code);
  const tokenFor = key => rates?.tokens.find(t => t.mint === key);
  const symbolFor = () => tokenFor(mint)?.symbol || quote?.token.symbol || (mint === SOL ? 'SOL' : mint === USDC ? 'USDC' : short(mint));
  function localPrice(n, code) {
    if (!usable(n) || !code) return '—';
    const fiat = infoFor(code);
    if (fiat) return fiat.symbol + money(n, Number.isInteger(n) ? 0 : fiat.decimals, Math.max(fiat.decimals, 6));
    return new Intl.NumberFormat('en-US',{style:'currency',currency:code,currencyDisplay:'narrowSymbol',minimumFractionDigits:Number.isInteger(n) ? 0 : 2,maximumFractionDigits:6}).format(n);
  }
  function usd(n) {
    if (!usable(n) || n <= 0) return 'Price unavailable';
    return '$' + (n < 0.01 ? n.toLocaleString('en-US',{maximumSignificantDigits:4}) : money(n,2, n < 1 ? 4 : 2));
  }
  function node(tag, text, cls) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  }
  function icon(name, cls) {
    const ns = 'http://www.w3.org/2000/svg';
    const el = document.createElementNS(ns,'svg'), use = document.createElementNS(ns,'use');
    use.setAttribute('href','#i-' + name);
    el.setAttribute('aria-hidden','true');
    if (cls) el.setAttribute('class',cls);
    el.append(use);
    return el;
  }
  function emptyQr(id) { $(id).replaceChildren(icon('qr','qr-empty')); }
  function pressed(id, on) { $(id).setAttribute('aria-pressed', String(on)); }
  function setLink(id, href) {
    const el = $(id);
    if (href) el.href = href; else el.removeAttribute('href');
    el.setAttribute('aria-disabled',String(!href));
  }
  function notify(message) {
    $('toast').textContent = message; $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').hidden = true; },3500);
  }
  function notice(message, retry = true) {
    $('noticeText').textContent = message;
    $('notice').hidden = !message; $('retry').hidden = !retry;
  }
  function addressValid(value) {
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)) return false;
    const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
    let n = 0n;
    for (const char of value) n = n * 58n + BigInt(alphabet.indexOf(char));
    return (value.match(/^1*/)[0].length + (n ? Math.ceil(n.toString(2).length / 8) : 0)) === 32;
  }
  async function json(path, signal) {
    const response = await fetch(path,{signal,headers:{Accept:'application/json'},cache:'no-store'});
    if (!response.ok) throw new Error('Service unavailable');
    const data = await response.json();
    if (data.ok === false) throw new Error('Service unavailable');
    return data;
  }
  function cancel(key) {
    requests.get(key)?.abort();
    requests.delete(key);
  }
  // Only the most recent response for each surface can update that surface.
  async function run(key, task, success, failure) {
    cancel(key);
    const control = new AbortController();
    requests.set(key,control);
    const timer = setTimeout(() => control.abort(),22000);
    try {
      const result = await task(control.signal);
      if (requests.get(key) === control) success(result);
    } catch {
      if (requests.get(key) === control) failure();
    } finally {
      clearTimeout(timer);
      if (requests.get(key) === control) requests.delete(key);
    }
  }
  function provenance(group, entries) {
    sources.set(group,entries || []);
    const entriesByEndpoint = new Map();
    for (const list of sources.values()) for (const entry of list) {
      const previous = entriesByEndpoint.get(entry.endpoint);
      if (!previous || entry.fetchedAt >= previous.fetchedAt) entriesByEndpoint.set(entry.endpoint,entry);
    }
    const rows = Array.from(entriesByEndpoint.values(), entry => {
      const li = node('li',entry.endpoint);
      const date = new Date(entry.fetchedAt);
      if (Number.isFinite(date.getTime())) {
        const time = node('time',date.toISOString().replace('T',' ').replace(/\.\d{3}Z$/,' UTC') + (entry.cached ? ' · Cached' : ''));
        time.dateTime = date.toISOString(); li.append(time);
      }
      return li;
    });
    $('sources').replaceChildren(...(rows.length ? rows : [node('li','Source timestamps will appear when live data arrives.')]));
  }
  function fromPreset(preset) {
    return {id:preset.id, label:preset.merchantName, item:preset.item, amount:preset.amount,
      currency:preset.currency, merchant:preset.merchantWallet, city:preset.city};
  }
  function parameters(b, token) {
    return new URLSearchParams({merchant:b.merchant,amount:String(b.amount),currency:b.currency,label:b.label,item:b.item,mint:token});
  }
  function checkoutUrl(b, token) {
    const url = new URL('/', location.origin);
    url.search = parameters(b,token); return url.href;
  }
  function quotePath(b, token) {
    const params = parameters(b,token);
    params.set('message', b.item); params.delete('item');
    return '/api/quote?' + params;
  }
  function startupBill(base) {
    const shared = ['merchant','amount','currency','label','item'].some(key => initial.has(key));
    const b = {...base};
    for (const key of ['merchant','label','currency','item']) if (initial.has(key)) b[key] = initial.get(key).trim();
    if (initial.has('amount')) b.amount = Number(initial.get('amount'));
    b.currency = b.currency?.toLowerCase();
    if (shared && !initial.has('item')) {
      b.item = rates?.presets.find(p => p.merchantWallet === b.merchant && p.merchantName === b.label && p.amount === b.amount && p.currency === b.currency)?.item || 'Payment request';
    }
    if (!addressValid(mint) || !addressValid(b.merchant || '') || !(usable(b.amount) && b.amount > 0) ||
        !currencies.includes(b.currency) || !b.label || b.label.length > 80 || !b.item || b.item.length > 160) throw new Error('Invalid checkout link');
    if (shared) {
      const match = rates?.presets.find(p => p.merchantWallet === b.merchant && p.merchantName === b.label && p.amount === b.amount && p.currency === b.currency && p.item === b.item);
      b.id = match?.id; b.city = match?.city;
    }
    return b;
  }
  function redrawOptions(container, options) {
    const focused = container.contains(document.activeElement) ? document.activeElement.dataset.key : '';
    container.replaceChildren(...options);
    if (focused) options.find(el => el.dataset.key === focused)?.focus({preventScroll:true});
  }
  function renderPresets() {
    const options = presetLabels.map(([id,label,country],i) => {
      const p = rates?.presets.find(entry => entry.id === id);
      const btn = node('button'), details = node('span',undefined,'preset-text');
      btn.dataset.key = id;
      btn.setAttribute('aria-pressed',String(bill ? bill.id === id : !startupError && i === 0));
      btn.disabled = !p;
      details.append(node('strong',label),node('small',p ? localPrice(p.amount,p.currency) : '—','mono'));
      btn.append(node('span',country,'preset-code'),details);
      btn.onclick = () => {
        startupError = ''; if (!addressValid(mint)) mint = SOL;
        bill = fromPreset(p); direct = false;
        notice(''); renderPresets(); loadQuote();
      };
      return btn;
    });
    redrawOptions($('presets'),options);
  }
  function balanceFor(key) {
    return wallet?.holdings.reduce((total,h) => total + (h.mint === key ? h.amount : 0),0) || 0;
  }
  function renderTokens() {
    const list = rates?.tokens || tokens.map(([symbol,,color]) => ({symbol,color,mint:symbol === 'SOL' ? SOL : symbol === 'USDC' ? USDC : ''}));
    const options = list.map(t => {
      const btn = node('button',undefined,'token'), top = node('span',undefined,'token-top');
      const mark = tokenDisplay.get(t.symbol.toUpperCase());
      const dot = node('span',mark?.mark || t.symbol[0],'token-dot' + (t.mint === SOL ? ' sol' : ''));
      dot.style.setProperty('--token-color',t.color || mark?.color);
      dot.setAttribute('aria-hidden','true');
      top.append(dot,node('span',t.symbol));
      btn.dataset.key = t.symbol; btn.setAttribute('aria-pressed',String(mint === t.mint));
      btn.disabled = !t.mint || !bill;
      const price = usd(t.priceUsd);
      btn.append(top,node('span',usable(t.priceUsd) && t.priceUsd > 0 ? price : '—', 'token-price mono'));
      btn.setAttribute('aria-label',t.symbol + ', ' + price + (coverage.get(t.mint) ? ', covers bill' : ''));
      if (coverage.get(t.mint)) btn.append(node('span','✓ Covers bill','covered'));
      btn.onclick = () => chooseMint(t.mint);
      return btn;
    });
    redrawOptions($('tokens'),options);
    const custom = bill && !list.some(t => t.mint === mint);
    $('customSelection').hidden = !custom;
    $('customSelection').textContent = custom ? 'Selected token · ' + symbolFor() + ' · ' + short(mint) : '';
  }
  function chooseMint(key) {
    mint = key; direct = key === USDC; loadQuote();
  }
  function renderBill() {
    $('shop').textContent = bill?.label || (startupError ? 'Payment request' : 'Seoul Roasters');
    $('item').textContent = bill?.item || (startupError ? 'Check the shared link.' : 'Iced Oat Latte & Croissant');
    const city = bill ? bill.city : (startupError ? '' : 'Seoul, KR');
    $('city').replaceChildren(...(city ? [icon('pin'),document.createTextNode(city)] : []));
    $('price').textContent = bill ? localPrice(bill.amount,bill.currency) : '—';
    $('currencyCode').textContent = bill?.currency.toUpperCase() || '';
    const q = quote?.quote;
    $('equivalent').textContent = q ? '= ' + usdcText(q.usdcAmount) : '— USDC';
    const fx = q?.fiatPerUsdc || (bill && infoFor(bill.currency)?.perUsdc);
    $('rate').replaceChildren();
    if (fx > 0) {
      $('rate').append('Live CoinGecko rate ',node('span',(quote?.fiat.symbol || infoFor(bill.currency).symbol) + money(fx,0,4) + ' / USDC','mono'));
    } else $('rate').textContent = catalogBusy || requests.has('quote') ? 'Checking the live rate…' : 'Live rate unavailable';
  }
  function renderSafety(pending) {
    const q = quote?.quote;
    $('safety').dataset.state = q?.status || '';
    $('status').textContent = q ? ({READY:'Ready to pay',CAUTION:'Use care',BLOCKED:'Blocked'}[q.status]) : pending ? 'Checking' : 'Unavailable';
    $('headline').textContent = q?.headline || (pending ? 'Checking your payment' : 'Waiting for a live quote');
    let explanation = pending ? 'Checking the price and cost to pay with this token.' : 'A live quote is needed to check this payment.';
    if (q?.isDirectUsdc) explanation = 'USDC goes straight to the shop without a swap.';
    else if (q?.status === 'READY') explanation = 'There is enough of this token available to exchange your payment at close to the quoted price.';
    else if (q?.status === 'CAUTION') explanation = 'The exchange may cost more than usual. Compare the estimated cost below with paying in USDC.';
    else if (q?.status === 'BLOCKED') explanation = 'Choose another token or use Direct USDC to pay this bill.';
    $('explanation').textContent = q && direct && mint !== USDC ? 'Direct USDC bypasses the swap. The figures below describe the selected token.' : explanation;
    $('liquidity').textContent = q?.isDirectUsdc ? 'Direct transfer' : usable(q?.bestPoolReserveUsd) ? '$' + Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:1}).format(q.bestPoolReserveUsd) : '—';
    $('swapCost').textContent = usable(q?.totalCostPct) ? money(q.totalCostPct,0,3) + '%' : '—';
    $('score').textContent = usable(q?.gtScore) ? money(q.gtScore,0,1) + ' / 100' : q ? 'Unrated' : '—';
  }
  function validUri(value, b, token) {
    try {
      const url = new URL(value);
      return url.protocol === 'solana:' && url.pathname === b.merchant && Number(url.searchParams.get('amount')) > 0 &&
        (url.searchParams.get('spl-token') || SOL) === token;
    } catch { return false; }
  }
  function showQr(id, uri) {
    try { $(id).innerHTML = window.renderQrSvg(uri); }
    catch (error) {
      if (!(error instanceof RangeError)) throw error;
      // Solana Pay labels and messages are optional display text. Preserve the payment and memo.
      const compact = new URL(uri);
      compact.searchParams.delete('label'); compact.searchParams.delete('message');
      $(id).innerHTML = window.renderQrSvg(compact.href);
    }
  }
  function renderPayment(pending = false) {
    const q = quote?.quote, payment = quote?.payment;
    const useUsdc = direct || mint === USDC;
    const target = useUsdc ? USDC : mint;
    const allowed = q && (useUsdc || ['READY','CAUTION'].includes(q.status));
    const uri = useUsdc ? payment?.solanaPayUsdcUri : payment?.solanaPayUri;
    selectedUri = allowed && validUri(uri,bill,target) ? uri : '';
    pressed('selectedQr',!direct); pressed('directQr',direct);
    $('selectedQr').disabled = !q; $('directQr').disabled = !q;
    const symbol = useUsdc ? 'USDC' : symbolFor();
    const amount = selectedUri ? Number(new URL(selectedUri).searchParams.get('amount')) : null;
    $('payAmount').textContent = usable(amount) ? money(amount,useUsdc ? 2 : 0,9) + ' ' + symbol : '—';
    $('payAmount').classList.toggle('long-amount', $('payAmount').textContent.length > 16);
    $('receiveLabel').textContent = useUsdc ? 'Shop receives' : 'Direct transfer';
    $('receiveAmount').textContent = useUsdc ? usdcText(q?.usdcAmount) : selectedUri ? symbol + ' to shop' : '—';
    $('recipient').hidden = !bill;
    $('recipient').textContent = !bill ? '' : bill.merchant === SAMPLE
      ? 'Demo recipient · ' + short(SAMPLE) + ' · Do not send funds'
      : 'Recipient · ' + bill.merchant;
    $('recipient').title = bill?.merchant || '';
    let hint = pending ? 'Preparing your payment QR…' : 'Your QR appears when a live quote is available.';
    if (selectedUri) {
      showQr('qrContainer',selectedUri);
      hint = useUsdc ? 'Scan to send USDC directly to the shop.' : 'Scan to send ' + symbol + ' directly. For USDC settlement, swap first.';
    } else { emptyQr('qrContainer'); if (q) hint = q.status === 'BLOCKED' ? 'Choose Direct USDC or another token.' : 'This payment amount is unavailable.'; }
    $('qrHelp').textContent = hint;
    $('copyUri').disabled = !selectedUri;
    $('share').disabled = !bill;
    $('blink').disabled = !bill;
    $('pay').textContent = useUsdc ? 'Pay Direct USDC via Wallet' : 'Swap to USDC on Jupiter ↗';
    let href = '';
    if (selectedUri && useUsdc) href = selectedUri;
    else if (selectedUri && payment.jupiterSwapUrl?.startsWith('https://jup.ag/')) href = payment.jupiterSwapUrl;
    setLink('pay',href);
    if (useUsdc) $('pay').removeAttribute('target');
    else { $('pay').target = '_blank'; $('pay').rel = 'noopener noreferrer'; }
    $('paymentHelp').textContent = selectedUri && !useUsdc ? 'After swapping, choose Direct USDC to send ' + usdcText(q.usdcAmount) + ' to the shop.' : '';
    renderWallet();
  }
  function renderWallet() {
    $('connectLabel').textContent = walletAddress && !sampleWallet ? short(walletAddress) : 'Connect Wallet';
    $('sample').textContent = walletError ? 'Retry balance' : walletAddress ? 'Change wallet' : 'Load Sample Wallet';
    $('walletTitle').textContent = walletAddress ? (sampleWallet ? 'Sample wallet' : 'Connected wallet') : 'Wallet balance';
    $('walletInfo').replaceChildren();
    if (!walletAddress) { $('walletInfo').textContent = 'Connect Phantom or Solflare to check your balance.'; return; }
    $('walletInfo').append(node('span',short(walletAddress),'mono'),' · ');
    if (!wallet) { $('walletInfo').append(walletError ? 'Balance unavailable.' : 'Checking balance…'); return; }
    $('walletInfo').append(node('span','$' + money(wallet.totalValueUsd,2,2),'mono'));
    if (selectedUri) {
      const cost = Number(new URL(selectedUri).searchParams.get('amount'));
      const key = direct || mint === USDC ? USDC : mint;
      $('walletInfo').append(' · ' + (balanceFor(key) >= cost ? 'Covers bill' : 'Insufficient ' + (key === USDC ? 'USDC' : symbolFor())));
    }
  }
  function refreshCoverage() {
    cancel('coverage'); coverage.clear();
    if (quote && wallet && bill) {
      const q = quote.quote;
      if (q.tokenAmount > 0 && q.status !== 'BLOCKED') coverage.set(mint,balanceFor(mint) >= q.tokenAmount);
      if (q.usdcAmount > 0) coverage.set(USDC,balanceFor(USDC) >= q.usdcAmount);
      const others = (rates?.tokens || []).filter(t => t.mint !== mint && t.mint !== USDC && balanceFor(t.mint) > 0);
      if (others.length) {
        run('coverage',signal => Promise.allSettled(others.map(t => json(quotePath(bill,t.mint),signal))), results => {
          for (const result of results) if (result.status === 'fulfilled') {
            const d = result.value;
            coverage.set(d.token.mint,d.quote.status !== 'BLOCKED' && d.quote.tokenAmount > 0 && balanceFor(d.token.mint) >= d.quote.tokenAmount);
          }
          renderTokens();
        },() => {});
      }
    }
    renderTokens();
  }
  function resetBlink() {
    cancel('blink'); $('blink').setAttribute('aria-expanded','false'); $('blinkPreview').hidden = true;
    $('blinkPreview').textContent = '';
  }
  function loadQuote() {
    cancel('quote'); resetBlink(); quote = null; selectedUri = '';
    provenance('quote',[]); refreshCoverage(); renderBill(); renderPayment(Boolean(bill)); renderSafety(Boolean(bill));
    if (!bill) return;
    if (!catalogError) notice('');
    run('quote',signal => json(quotePath(bill,mint),signal), data => {
      quote = data; provenance('quote',data.provenance); renderBill(); renderSafety(false); renderPayment(); refreshCoverage();
    },() => {
      renderSafety(false); renderPayment();
      if (mode === 'checkout') notice('The live quote is unavailable. Try again to refresh this bill.');
    });
  }
  function loadRates() {
    catalogBusy = true;
    if (mode === 'checkout') notice('');
    run('rates',signal => json('/api/rates',signal), data => {
      catalogBusy = false; catalogError = false; rates = data;
      provenance('rates',data.provenance);
      if (!initialized) {
        try { bill = startupBill(fromPreset(rates.presets[0])); }
        catch { startupError = 'This checkout link has invalid payment details. Select a merchant bill to continue.'; }
        initialized = true;
      }
      if (mint === USDC && !quote) direct = true;
      renderPresets(); renderTokens();
      if (mode === 'checkout') { loadQuote(); if (startupError) notice(startupError,false); }
      else { notice(''); updatePos(); }
    },() => {
      catalogBusy = false; catalogError = true;
      // A complete shared bill can still be quoted if only the catalog is unavailable.
      if (!initialized && ['amount','currency','label','merchant'].every(key => initial.has(key))) {
        try { bill = startupBill({item:'Payment request'}); initialized = true; }
        catch { startupError = 'This checkout link has invalid payment details.'; }
      }
      renderPresets(); renderTokens();
      if (mode === 'checkout') {
        loadQuote();
        notice(startupError || 'Live merchant rates are unavailable. Try again to load the latest prices.');
      } else updatePos();
    });
  }

  function loadWallet(address, sample = false) {
    if (!addressValid(address)) return;
    walletAddress = address; wallet = null; sampleWallet = sample; walletError = false;
    provenance('wallet',[]); renderWallet(); refreshCoverage();
    run('wallet',signal => json('/api/wallet?address=' + encodeURIComponent(address),signal), data => {
      wallet = data; provenance('wallet',data.provenance); renderWallet(); refreshCoverage();
    },() => { walletError = true; renderWallet(); });
  }
  function walletChanged(key) {
    if (sampleWallet) return;
    if (key) { loadWallet(key.toString()); return; }
    cancel('wallet'); walletAddress = ''; wallet = null; walletError = false;
    provenance('wallet',[]); refreshCoverage(); renderWallet();
  }
  const walletDisconnected = () => walletChanged(null);
  function bindProvider(next) {
    provider?.removeListener?.('accountChanged',walletChanged);
    provider?.removeListener?.('disconnect',walletDisconnected);
    provider = next;
    provider?.on?.('accountChanged',walletChanged);
    provider?.on?.('disconnect',walletDisconnected);
  }
  function showWallet() {
    const phantom = window.phantom?.solana || (window.solana?.isPhantom && window.solana);
    const solflare = window.solflare || (window.solana?.isSolflare && window.solana);
    const options = new Map();
    if (phantom?.connect) options.set(phantom,'Phantom');
    if (solflare?.connect) options.set(solflare,'Solflare');
    if (!options.size && window.solana?.connect) options.set(window.solana,'Solana wallet');
    $('walletMessage').textContent = options.size ? 'Choose a wallet to check which tokens cover this bill.' : 'Open this page in Phantom or Solflare, or explore a sample wallet balance.';
    $('walletOptions').replaceChildren(...Array.from(options,([extension,name]) => {
      const btn = node('button',name,'dark wide');
      btn.onclick = async () => {
        btn.disabled = true;
        try {
          const connection = await extension.connect();
          const address = (connection?.publicKey || extension.publicKey)?.toString();
          if (!addressValid(address || '')) throw new Error('Wallet address unavailable');
          bindProvider(extension); loadWallet(address);
          if ($('walletDialog').open) $('walletDialog').close();
        } catch { $('walletMessage').textContent = 'Connection didn’t finish. Try again or choose the sample wallet.'; }
        finally { btn.disabled = false; }
      };
      return btn;
    }));
    $('walletDialog').showModal();
  }
  function useSample() {
    bindProvider(null); loadWallet(SAMPLE,true);
    if ($('walletDialog').open) $('walletDialog').close();
  }
  async function copy(value, message) {
    if (!value) return;
    try { await navigator.clipboard.writeText(value); notify(message); }
    catch {
      $('manualCopy').value = value; $('copyDialog').showModal(); $('manualCopy').select();
    }
  }
  function toggleBlink() {
    if (!$('blinkPreview').hidden) { resetBlink(); return; }
    if (!bill) return;
    const params = parameters(bill,direct ? USDC : mint);
    $('blink').setAttribute('aria-expanded','true');
    $('blinkPreview').hidden = false; $('blinkPreview').textContent = 'Loading action…';
    run('blink',signal => json('/api/actions/pay?' + params,signal),data => {
      $('blinkPreview').textContent = JSON.stringify(data,null,2);
    },() => { $('blinkPreview').textContent = 'The action preview is unavailable. Close and reopen it to retry.'; });
  }
  function clearPos() {
    clearTimeout(formTimer); cancel('pos'); posQuote = null; posBill = null;
    $('posLink').disabled = $('posBlink').disabled = true;
    setLink('openCheckout',''); emptyQr('posQr'); provenance('pos',[]);
  }
  function updatePos() {
    clearPos();
    const form = $('merchantForm');
    const b = Object.fromEntries(new FormData(form));
    b.label = b.label.trim(); b.item = b.item.trim(); b.merchant = b.merchant.trim(); b.amount = Number(b.amount);
    const amountOkay = usable(b.amount) && b.amount > 0;
    const addressOkay = addressValid(b.merchant);
    $('merchantWallet').setCustomValidity(!b.merchant || addressOkay ? '' : 'Enter a valid Solana wallet address.');
    $('merchantAmount').setCustomValidity(!form.elements.amount.value || amountOkay ? '' : 'Enter a price greater than zero.');
    $('formHint').textContent = b.merchant && !addressOkay ? 'Enter a valid Solana receiving address.' : b.merchant === SAMPLE ? 'Demo address. Replace it with your own before accepting payments.' : 'USDC payments go to this address.';
    $('posShop').textContent = b.label || 'Your shop'; $('posItem').textContent = b.item;
    $('posPrice').textContent = amountOkay ? localPrice(b.amount,b.currency) + ' ' + b.currency.toUpperCase() : '—';
    const fx = infoFor(b.currency)?.perUsdc;
    $('posUsdc').textContent = amountOkay && fx > 0 ? '≈ ' + usdcText(Number((b.amount / fx).toFixed(2))) : '—';
    $('posHint').textContent = 'Complete the bill to generate a payment QR.';
    if (!form.checkValidity() || !b.label || !b.item || !amountOkay || !addressOkay) return;
    $('posHint').textContent = 'Preparing your USDC request…';
    formTimer = setTimeout(() => {
      run('pos',signal => json(quotePath(b,USDC),signal),data => {
        if (data.quote.status === 'BLOCKED' || !validUri(data.payment.solanaPayUsdcUri,b,USDC)) {
          $('posHint').textContent = 'This amount cannot be sent with the current quote. Check the price.'; return;
        }
        posBill = b; posQuote = data;
        provenance('pos',data.provenance); $('posUsdc').textContent = usdcText(data.quote.usdcAmount);
        showQr('posQr',data.payment.solanaPayUsdcUri); $('posHint').textContent = b.merchant === SAMPLE ? 'Demo QR · Do not send funds.' : 'Scan to pay this shop directly in USDC.';
        $('posLink').disabled = $('posBlink').disabled = false; setLink('openCheckout',checkoutUrl(b,USDC));
      },() => {
        $('posHint').textContent = 'The live quote is unavailable.';
        if (mode === 'create') notice('The request could not be priced. Try again to refresh the preview.');
      });
    },300);
  }
  function setMode(next) {
    if (next === mode) return;
    mode = next;
    const create = mode === 'create';
    pressed('checkoutMode',!create); pressed('createMode',create);
    $('checkoutView').hidden = create; $('createView').hidden = !create;
    $('pageTitle').textContent = create ? 'Create a request' : 'Customer checkout';
    $('pageIntro').textContent = create ? 'Price a bill in local currency and share it with your customer.' : 'Pick a merchant bill and pay with a token you own.';
    document.title = 'PayAnySol · ' + (create ? 'Create Request' : 'Checkout');
    notice('');
    if (create) {
      cancel('quote'); cancel('coverage'); resetBlink();
      if (!posStarted) {
        $('merchantName').value = bill?.label || ''; $('merchantItem').value = bill?.item || '';
        $('merchantAmount').value = bill?.amount ?? ''; $('merchantCurrency').value = bill?.currency || 'krw';
        $('merchantWallet').value = (walletAddress && !sampleWallet) ? walletAddress : (bill?.merchant || SAMPLE);
        posStarted = true;
      }
      updatePos();
    } else {
      clearPos();
      if (catalogError) loadRates();
      else { loadQuote(); if (startupError) notice(startupError,false); }
    }
  }
  $('merchantCurrency').replaceChildren(...currencies.map(code => new Option(code.toUpperCase(),code)));
  const sideSizes = new ResizeObserver(entries => {
    for (const entry of entries) {
      entry.target.style.setProperty('--card-height',entry.target.offsetHeight + 'px');
    }
  });
  document.querySelectorAll('.side').forEach(card => sideSizes.observe(card));
  $('checkoutMode').onclick = () => setMode('checkout'); $('createMode').onclick = () => setMode('create');
  $('connect').onclick = showWallet; $('closeWallet').onclick = () => $('walletDialog').close();
  $('sampleDialog').onclick = useSample;
  $('sample').onclick = () => { if (walletError) loadWallet(walletAddress,sampleWallet); else if (walletAddress) showWallet(); else useSample(); };
  $('closeCopy').onclick = () => $('copyDialog').close();
  $('copyUri').onclick = () => copy(selectedUri,'Solana Pay URI copied');
  $('share').onclick = () => { if (bill) copy(checkoutUrl(bill,direct ? USDC : mint),'Checkout link copied'); };
  $('blink').onclick = toggleBlink;
  $('selectedQr').onclick = () => { direct = false; resetBlink(); renderPayment(); renderSafety(false); };
  $('directQr').onclick = () => { direct = true; resetBlink(); renderPayment(); renderSafety(false); };
  $('mintInput').oninput = () => $('mintInput').setCustomValidity('');
  $('mintForm').onsubmit = event => {
    event.preventDefault();
    const input = $('mintInput'), key = input.value.trim();
    if (!addressValid(key)) { input.setCustomValidity('Enter a valid Solana token mint address.'); input.reportValidity(); return; }
    if (!bill) { notify('Choose a merchant bill when the live catalog is available.'); return; }
    chooseMint(key);
  };
  $('merchantForm').oninput = () => { notice(''); updatePos(); };
  $('merchantForm').onsubmit = event => event.preventDefault();
  $('posLink').onclick = () => { if (posBill) copy(checkoutUrl(posBill,USDC),'Customer checkout link copied'); };
  $('posBlink').onclick = () => { if (posQuote) copy(posQuote.payment.blinkUrl,'Solana Blink URL copied'); };
  $('retry').onclick = () => {
    notice('');
    if (mode === 'create') updatePos();
    else if (catalogError || !rates) loadRates();
    else loadQuote();
  };
  // Refresh on return from a wallet or exchange after the backend's price cache has expired.
  let hiddenAt = 0;
  document.addEventListener('visibilitychange',() => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (!hiddenAt || Date.now() - hiddenAt < 60000) return;
    hiddenAt = 0;
    loadRates();
    if (walletAddress) loadWallet(walletAddress,sampleWallet);
  });
  renderPresets(); renderTokens(); renderBill(); renderWallet(); renderSafety(true); renderPayment(true);
  emptyQr('posQr'); provenance('rates',[]); loadRates();
})();
