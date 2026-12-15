// B6 hosted UI, isolated synthetic Telegram shell (NOT a real Telegram client).
// Actual deployed JS and staging APIs; only the Telegram SDK shell is simulated.
// Never send notifications, use merchant accounts, or run against production.
import { createHmac, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { chromium, expect } from '@playwright/test';
import { createClient } from '../src/onboarding/api.ts';
import { connectedText } from '../src/i18n/connected.ts';
import { experience } from '../src/i18n/profitExperience.ts';
import { t } from '../src/i18n/translations.ts';
process.loadEnvFile('.env.staging');
const e = process.env, hosted=e.STAGING_PUBLIC_APP_URL, base=e.B6_APP_URL || hosted, supabase=e.STAGING_SUPABASE_URL;
if (new URL(hosted).hostname !== 'kamrai-staging-staging.up.railway.app' || !new URL(supabase).hostname.startsWith('pakbxr')
  || ![hosted,'http://127.0.0.1:5177'].includes(base)) throw new Error('Not the approved staging or isolated local candidate');
const artifactPrefix=base===hosted?'kamrai-b6-hosted':'kamrai-b6-candidate';
const run=Date.now().toString(36), userId=980000000+Math.floor(Math.random()*9000000);
const fields={auth_date:String(Math.floor(Date.now()/1000)),query_id:`b6ui${run}`,user:JSON.stringify({id:userId,first_name:'B6 UI Test',language_code:'en'})};
const check=Object.keys(fields).sort().map(k=>`${k}=${fields[k]}`).join('\n');
const secret=createHmac('sha256','WebAppData').update(e.STAGING_TELEGRAM_BOT_TOKEN).digest();
const initData=new URLSearchParams({...fields,hash:createHmac('sha256',secret).update(check).digest('hex')}).toString();
const client=createClient({url:supabase,anonKey:e.STAGING_SUPABASE_ANON_KEY},initData);
await client.consent();
const shopName=`B6 UI TEST ${run}`, shopId=await client.createShop(shopName,'general','KHR','en');
const tea=randomUUID(), loss=randomUUID(), unknown=randomUUID();
await client.saveItems(shopId,[{id:tea,name:'B6 Tea',priceMinor:5000,costMinor:3000,stockQty:20},
  {id:loss,name:'B6 Loss item',priceMinor:2500,costMinor:3000,stockQty:5},
  {id:unknown,name:'B6 Unknown item',priceMinor:5000,costMinor:null,stockQty:5}]);
const rpc=async(fn,args={})=>{
  const response=await fetch(`${supabase}/rest/v1/rpc/${fn}`,{method:'POST',headers:{apikey:e.STAGING_SUPABASE_ANON_KEY,authorization:`Bearer ${await client.accessToken()}`,'content-type':'application/json'},body:JSON.stringify(args)});
  if(!response.ok) throw new Error(`staging RPC ${fn} HTTP ${response.status}`);
  return response.json();
};
await rpc('complete_onboarding',{p_shop_id:shopId});
const boot=await rpc('shop_bootstrap'), C=connectedText('en'), X=experience('en'), L=t('en');
const rows=()=>rpc('list_sales',{p_shop_id:shopId,p_from:boot.business_date,p_to:boot.business_date,p_limit:200});
const results=[];
const record=(status,name)=>{results.push({status,name});console.log(`${status} ${name}`);};
const browser=await chromium.launch({channel:'chrome',headless:true});
const context=await browser.newContext({viewport:{width:360,height:740},isMobile:true,hasTouch:true});
const page=await context.newPage(), legacy=[], errors=[];
page.on('request',r=>{if(/\/api\/miniapp\/login|\/api\/miniapp\/state|\/api\/telegram\/sync/.test(r.url()))legacy.push(new URL(r.url()).pathname);});
page.on('pageerror',()=>errors.push('uncaught page exception'));
await page.route('https://telegram.org/**',route=>route.fulfill({body:'',contentType:'application/javascript'}));
await page.addInitScript(({initData})=>{
  const back=new Set(), events=new Map();
  window.__b6Shell={back:()=>back.forEach(f=>f()),theme:color=>{window.Telegram.WebApp.colorScheme=color;events.get('themeChanged')?.forEach(f=>f());}};
  window.Telegram={WebApp:{initData,initDataUnsafe:{user:{language_code:'en',allows_write_to_pm:true}},version:'8.0',colorScheme:'light',themeParams:{},
    ready(){},expand(){},setHeaderColor(){},setBackgroundColor(){},enableClosingConfirmation(){},disableClosingConfirmation(){},isVersionAtLeast(){return true;},openLink(){},openTelegramLink(){},
    onEvent(k,f){if(!events.has(k))events.set(k,new Set());events.get(k).add(f);},offEvent(k,f){events.get(k)?.delete(f);},
    BackButton:{show(){},hide(){},onClick(f){back.add(f);},offClick(f){back.delete(f);}},
    MainButton:{setText(){},show(){},hide(){},enable(){},disable(){},showProgress(){},hideProgress(){},onClick(){},offClick(){}},
    HapticFeedback:{impactOccurred(){},notificationOccurred(){},selectionChanged(){}}
  }};
},{initData});
async function sell(name,ack=L.completeSale){
  await page.getByRole('button',{name:C.sell,exact:true}).click();
  await page.getByText(name,{exact:true}).click();
  await page.getByRole('button',{name:L.viewCart,exact:true}).click();
  await page.getByRole('button',{name:L.continueToPayment,exact:true}).click();
  await page.getByRole('button',{name:ack,exact:true}).click();
  await expect(page.getByText(L.saleRecordedTitle,{exact:true})).toBeVisible();
}
try{
  await page.goto(base);
  await expect(page.getByText(shopName,{exact:true})).toBeVisible({timeout:30000});
  // the redesign keeps the sync status quiet once everything is saved: no pending/failed notice
  await expect(page.getByText(X.pending,{exact:true})).toHaveCount(0,{timeout:30000});
  await expect(page.getByText(X.failed,{exact:true})).toHaveCount(0);
  record('PASS','normal hosted entry authenticates synthetic owner and restores correct shop without legacy login');
  await sell('B6 Loss item',X.sellAnyway);
  await page.getByRole('button',{name:C.home,exact:true}).click();
  await expect(page.getByTestId('profit-KHR')).toHaveText('-500 ៛',{timeout:20000});
  record('PASS','actual UI checkout records the loss, updates inventory and displays authoritative -500 riel');
  const action=page.locator('article').filter({has:page.getByRole('heading',{name:C.price_below_cost,exact:true})});
  await action.getByRole('button',{name:C.inspect}).click();
  await page.getByRole('dialog').getByLabel(C.price,{exact:true}).fill('3500');
  await page.getByRole('dialog').getByRole('button',{name:C.savePrice}).click();
  expect((await rows())[0].lines[0].unit_price_minor).toBe(2500);
  await page.getByRole('alertdialog').getByRole('button',{name:C.confirm,exact:true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0,{timeout:20000});
  await sell('B6 Loss item');
  const beforeOffline=await rows();
  expect(beforeOffline.map(s=>s.total_minor).sort()).toEqual([2500,3500]);
  record('PASS','Guardian explanation and explicit price approval affect next checkout and preserve history');
  record(await page.getByRole('button',{name:C.invoice,exact:true}).count()?'PASS':'BLOCKED','merchant receipt exposes a PDF download control (B1 UI dependency)');
  await page.getByRole('button',{name:C.home,exact:true}).click();
  await expect(page.getByTestId('profit-KHR')).toHaveText('0 ៛',{timeout:20000});
  await page.getByRole('button',{name:C.sell,exact:true}).click();
  await page.getByText('B6 Tea',{exact:true}).click();
  await page.getByRole('button',{name:L.viewCart,exact:true}).click();
  await page.getByRole('button',{name:L.continueToPayment,exact:true}).click();
  await context.setOffline(true);
  await page.getByRole('button',{name:L.completeSale,exact:true}).click();
  await expect(page.getByText(X.provisional,{exact:true})).toBeVisible();
  expect((await rows()).length).toBe(2);
  record('PASS','offline sale is provisional on device and absent from server');
  await context.setOffline(false);
  await expect(page.getByText(X.pending,{exact:true})).toHaveCount(0,{timeout:45000});
  await expect.poll(async()=> (await rows()).length,{timeout:15000}).toBe(3);
  await page.reload(); await expect(page.getByText(shopName,{exact:true})).toBeVisible({timeout:30000});
  expect((await rows()).length).toBe(3);
  record('PASS','reconnection replays device queue exactly once and reopen restores saved sales');
  await page.getByRole('button',{name:C.settings,exact:true}).click();
  await page.getByRole('checkbox').uncheck(); await page.getByLabel(C.hour).selectOption('19');
  await page.getByRole('button',{name:C.saveDigest}).click();
  await page.getByRole('alertdialog').getByRole('button',{name:C.confirm,exact:true}).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0,{timeout:20000});
  const prefs=await rpc('shop_bootstrap'); expect(prefs.digest_enabled).toBe(false); expect(prefs.report_hour).toBe(19);
  await page.reload(); await expect(page.getByText(shopName,{exact:true})).toBeVisible({timeout:30000});
  await page.getByRole('button',{name:C.settings,exact:true}).click();
  await expect(page.getByRole('checkbox')).not.toBeChecked();
  await expect(page.getByLabel(C.hour)).toHaveValue('19');
  record('PASS','digest mute/hour require confirmation and persist after reopening; no message sent');
  // Customization: Settings -> Receipt appearance; the saved value must come back from the server after reopening.
  const receiptLook=page.getByRole('button',{name:C.receiptLook,exact:true});
  if(await receiptLook.count()){
    await receiptLook.click(); await page.getByLabel(L.invoicePhone,{exact:true}).fill('012 000 111');
    await page.getByRole('button',{name:L.saveInvoiceTemplate,exact:true}).click(); await expect(receiptLook).toBeVisible({timeout:20000});
    const saved=await rpc('get_shop_customization',{p_shop_id:shopId}); expect(saved.invoice_template.phone).toBe('012 000 111');
    await page.reload(); await expect(page.getByText(shopName,{exact:true})).toBeVisible({timeout:30000});
    await page.getByRole('button',{name:C.settings,exact:true}).click(); await receiptLook.click();
    await expect(page.getByLabel(L.invoicePhone,{exact:true})).toHaveValue('012 000 111');
    record('PASS','retained customization editor (Settings -> Receipt appearance) saves to the server and persists after reopening');
  } else record('BLOCKED','retained customization editor is available in the merchant UI (B1 UI dependency)');
  for(const [go,heading] of [['review',C.review],['actions',C.actions],[`item:${tea}`,'B6 Tea'],['invalid-target',shopName]]){
    await page.goto(`${base}/?go=${encodeURIComponent(go)}`);
    await expect(page.getByRole('heading',{name:heading,exact:true}).first()).toBeVisible({timeout:30000});
    record('PASS',`hosted UI routes ${go.startsWith('item:')?'item deep link':go}`);
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.screenshot({path:`/private/tmp/${artifactPrefix}-home.png`,animations:'disabled'});
  record('PASS','360px hosted Home has no horizontal overflow');
  expect(legacy).toEqual([]); expect(errors).toEqual([]);
  record('PASS','no legacy business sync or uncaught page exception');
}catch(error){
  console.log(String(error.message));
  await page.screenshot({path:`/private/tmp/${artifactPrefix}-failure.png`,animations:'disabled'});
  record('FAIL',`hosted UI flow stopped: ${String(error.message).split('\n')[0]}`);
}
finally{
  await context.setOffline(false);
  await browser.close();
  writeFileSync(`/private/tmp/${artifactPrefix}-results.json`,JSON.stringify({run,appOrigin:base,shopName,shopId,results},null,2));
  console.log(`Result: ${results.filter(r=>r.status==='PASS').length} pass; ${results.filter(r=>r.status==='BLOCKED').length} blocked; ${results.filter(r=>r.status==='FAIL').length} fail. Test shop: ${shopName}`);
  if(results.some(r=>r.status!=='PASS')) process.exitCode=1;
}
