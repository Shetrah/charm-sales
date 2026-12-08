import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Camera, Check, ChevronDown, ChevronLeft, ChevronRight, Download, ExternalLink, FileText,
  History, Lock, Package, PackageCheck, PenLine, Search, Send, ShieldCheck, Trash2, ZoomIn, ZoomOut,
} from 'lucide-react';
import { Dialog, ErrorNotice, Field, Lookup, Loading, Status } from './components';
import { usePreferences } from './i18n';
import { rpc, supabase } from './lib/supabase';
import { type Profile, type Row } from './lib/data';
import { formatBusinessDateTime, nairobiDate } from './lib/dates';
import { cents, decimal, lineTotal } from './lib/money';
import {
  documentExtension, formatBytes, openPrivateFile, prepareDocument, uploadPrivate, validateDocument,
} from './lib/documents';
import { DynamicButton } from './DynamicButton';

export type OrderDocument = {
  id:number;order_id:number;kind:'contract'|'supporting'|'amendment';storage_path:string;file_name:string;
  mime_type:string;size_bytes:number|null;page_count:number|null;document_key:string;contract_version:number;uploaded_at:string;
};
export type ContractVersion = {
  id:number;order_id:number;version:number;reference:string;signed_by:string;terms:string;customer_type:string;
  status:string;submitted_by:number;submitted_at:string;amendment_reason:string|null;
  documents:Array<{id:number;name:string;kind:string;mime:string;pages:number|null}>;
};
type PendingUpload = {
  id:string;kind:'contract'|'supporting';file:File;path:string;prepared?:File;uploaded?:boolean;
  stage:'preparing'|'uploading'|'saving'|'error';progress:number;error?:unknown;
};
type LocalOrderDraft={draftId?:number;clientId:string;customerType:string;dueDate:string;lines:Array<{product_id:string;quantity:string;unit:string;unit_price:string;auto:boolean}>};
function readLocalOrderDraft(profileId:number,row:Row|null):LocalOrderDraft|null{
 if(row?.id)return null;
 try{const value=localStorage.getItem(`charm-order-entry-${profileId}`);if(!value)return null;const draft=JSON.parse(value) as LocalOrderDraft;if(!Array.isArray(draft.lines)||!draft.lines.length)return null;return draft;}catch{return null;}
}

const stamp=(value:string|null|undefined,language:'en'|'zh')=>formatBusinessDateTime(value,language);
const mimeLabel=(mime:string)=>mime==='application/pdf'?'PDF':mime==='image/png'?'PNG':mime==='image/webp'?'WebP':'JPEG';
export const contractStatusKey=(status:string)=>status==='submitted'?'contractSubmitted':status==='approved'?'contractApproved':status==='rejected'?'contractRejected':status==='amendment_required'?'contractAmendmentRequired':status==='superseded'?'contractSuperseded':'contractDraft';

function useOrderDocuments(orderId:number|null,scope:string){
 return useQuery({queryKey:[scope,'order-docs',orderId],enabled:!!orderId,queryFn:async()=>{
  const {data,error}=await supabase!.from('order_documents').select('*').eq('order_id',orderId).order('id');
  if(error)throw new Error(error.message);return (data??[]) as OrderDocument[];
 }});
}
function useOrderVersions(orderId:number|null,scope:string){
 return useQuery({queryKey:[scope,'order-versions',orderId],enabled:!!orderId,queryFn:async()=>{
  const {data,error}=await supabase!.from('order_contract_versions').select('*').eq('order_id',orderId).order('version',{ascending:false});
  if(error)throw new Error(error.message);return (data??[]) as ContractVersion[];
 }});
}
async function fetchOrderStatus(id:number){
 const {data,error}=await supabase!.from('orders').select('id,status,contract_status,contract_version,contract_file_count,contract_page_count,contract_file_name,receipt_status').eq('id',id).limit(1);
 if(error)throw new Error(error.message);return data?.[0] as Row|undefined;
}

export function ContractSummary({row,onOpen}:{row:Row;onOpen?:(documentId?:number)=>void}){
 const {t}=usePreferences();const status=String(row.contract_status??'draft');const count=Number(row.contract_file_count??0);
 return <div className="contract-summary">
  <span className="contract-summary-icon"><FileText size={17}/></span>
  <div className="contract-summary-text">
   <span className="contract-summary-title"><Status value={status}/>{Number(row.contract_version??0)>0&&<em>{t('versionLabel')} {row.contract_version}</em>}</span>
   {count>0?<small>{row.contract_file_name||t('noContractFile')} · {count} {t(count===1?'documentFile':'documentFiles')}{Number(row.contract_page_count??0)>0?` · ${row.contract_page_count} ${t(Number(row.contract_page_count)===1?'documentPage':'documentPages')}`:''}</small>:<small>{t('noContract')}</small>}
  </div>
  {onOpen&&<DynamicButton type="button" className="text-button contract-open" onClick={()=>onOpen()}>{t('viewContract')}</DynamicButton>}
 </div>;
}

export function ContractPreview({orderId,scope,initialId,onClose,order}:{orderId:number;scope:string;initialId?:number|null;onClose:()=>void;order?:Row|null}){
 const {t,language}=usePreferences();const docs=useOrderDocuments(orderId,scope);const versions=useOrderVersions(orderId,scope);
 const [selected,setSelected]=useState<number|null>(initialId??null);const [url,setUrl]=useState('');const [zoom,setZoom]=useState(1);const [error,setError]=useState<unknown>();const [downloading,setDownloading]=useState(false);
 useEffect(()=>{if(selected==null&&docs.data?.length)setSelected(docs.data[0].id);},[docs.data,selected]);
 const document=docs.data?.find(item=>item.id===selected)??null;const index=docs.data?.findIndex(item=>item.id===document?.id)??-1;
 useEffect(()=>{let alive=true;setUrl('');setError(undefined);if(!document)return;openPrivateFile(document.storage_path,120).then(next=>{if(alive)setUrl(next);}).catch(next=>{if(alive)setError(next);});return()=>{alive=false;};},[document?.id,document?.storage_path]);
 async function download(){if(!document)return;setDownloading(true);setError(undefined);try{const next=await openPrivateFile(document.storage_path,60,document.file_name);const link=window.document.createElement('a');link.href=next;link.download=document.file_name;link.rel='noopener';window.document.body.appendChild(link);link.click();link.remove();}catch(next){setError(next);}finally{setDownloading(false);}}
 const move=(direction:number)=>{if(!docs.data?.length)return;const next=(index+direction+docs.data.length)%docs.data.length;setSelected(docs.data[next].id);setZoom(1);};
 return <Dialog title={`${t('contract')} · ${t('orders')} #${orderId}`} onClose={onClose}>
  {order&&<ContractSummary row={order}/>}
  {docs.isPending?<Loading/>:docs.isError?<ErrorNotice error={docs.error} retry={()=>docs.refetch()}/>:!docs.data?.length?<div className="state"><FileText size={30}/><p>{t('noDocuments')}</p></div>:<>
   <div className="doc-preview-head">
    <div className="doc-preview-title"><strong>{document?.file_name}</strong><small>{document?`${mimeLabel(document.mime_type)} · ${formatBytes(document.size_bytes)}${document.page_count?` · ${document.page_count} ${t(document.page_count===1?'documentPage':'documentPages')}`:''} · ${stamp(document.uploaded_at,language)}`:''}</small></div>
    <div className="doc-preview-tools">
     <DynamicButton type="button" className="icon-button" aria-label={t('previousDocument')} disabled={(docs.data?.length??0)<2} onClick={()=>move(-1)}><ChevronLeft size={18}/></DynamicButton>
     <span>{index+1} {t('of')} {docs.data?.length}</span>
     <DynamicButton type="button" className="icon-button" aria-label={t('nextDocument')} disabled={(docs.data?.length??0)<2} onClick={()=>move(1)}><ChevronRight size={18}/></DynamicButton>
    </div>
   </div>
   {document?.mime_type.startsWith('image/')&&<div className="doc-zoom"><DynamicButton type="button" className="icon-button" aria-label={t('zoomOut')} onClick={()=>setZoom(value=>Math.max(.5,Math.round((value-.25)*100)/100))}><ZoomOut size={18}/></DynamicButton><DynamicButton type="button" className="text-button" onClick={()=>setZoom(1)}>{t('resetZoom')}</DynamicButton><DynamicButton type="button" className="icon-button" aria-label={t('zoomIn')} onClick={()=>setZoom(value=>Math.min(3,Math.round((value+.25)*100)/100))}><ZoomIn size={18}/></DynamicButton></div>}
   {!!error&&<ErrorNotice error={error}/>}
   <div className="doc-viewer">
    {!url?<Loading/>:document?.mime_type==='application/pdf'?<iframe className="doc-iframe" src={url} title={document.file_name}/>:<div className="doc-image-scroll"><img src={url} alt={document?.file_name??t('contract')} style={{transform:`scale(${zoom})`}}/></div>}
   </div>
   <div className="doc-preview-actions">
    <DynamicButton type="button" onClick={()=>document&&window.open(url||undefined,'_blank','noopener,noreferrer')} disabled={!url}><ExternalLink size={16}/>{t('openInNewTab')}</DynamicButton>
    <DynamicButton type="button" onClick={()=>void download()} disabled={downloading||!url}><Download size={16}/>{t('downloadFile')}</DynamicButton>
   </div>
   <p className="doc-private-hint"><ShieldCheck size={14}/>{t('documentViewerHint')}</p>
  </>}
  {!!versions.data?.length&&<section className="contract-history"><h3><History size={17}/>{t('contractHistory')}</h3>{versions.data.map(version=><details key={version.id} className="version-row"><summary><strong>{t('versionLabel')} {version.version}</strong><Status value={version.status}/><span>{stamp(version.submitted_at,language)}</span><small>{version.documents?.length??0} {t((version.documents?.length??0)===1?'documentFile':'documentFiles')}</small></summary><dl className="contract-meta"><div><dt>{t('contractReference')}</dt><dd>{version.reference}</dd></div><div><dt>{t('contractSignedBy')}</dt><dd>{version.signed_by}</dd></div><div><dt>{t('customerType')}</dt><dd>{t(version.customer_type==='wholesaler'?'orderTypeWholesaler':'orderTypeRetailer')}</dd></div>{version.amendment_reason&&<div><dt>{t('amendmentReason')}</dt><dd>{version.amendment_reason}</dd></div>}</dl><p className="contract-terms-read">{version.terms}</p></details>)}</section>}
  <div className="dialog-actions"><DynamicButton type="button" onClick={onClose}>{t('close')}</DynamicButton></div>
 </Dialog>;
}

export function OrderContractPanel({row,scope,profile,onPreview,onEdit,onSaved}:{row:Row;scope:string;profile?:Profile;onPreview:(documentId?:number)=>void;onEdit?:()=>void;onSaved:()=>void}){
 const {t,language}=usePreferences();const qc=useQueryClient();const docs=useOrderDocuments(Number(row.id),scope);const versions=useOrderVersions(Number(row.id),scope);
 const [action,setAction]=useState<'amend'|'receive'|null>(null);const [reason,setReason]=useState('');const [notes,setNotes]=useState('');const [busy,setBusy]=useState(false);const [error,setError]=useState<unknown>();const [notice,setNotice]=useState('');
 const status=String(row.contract_status??'draft');const canAccess=profile?.role==='admin'||(profile?.role==='salesperson'&&row.salesperson_id===profile?.id);
 const draftEditable=row.status==='draft'&&['draft','amendment_required'].includes(status);
 const canAmend=!!canAccess&&(row.status==='pending'||row.status==='rejected'||(row.status==='draft'&&status==='submitted'));
 const canReceive=profile?.role==='admin'&&row.status==='confirmed'&&status==='approved'&&row.receipt_status!=='received';
 async function run(work:()=>Promise<unknown>,message:string){setBusy(true);setError(undefined);try{await work();setNotice(t(message));setAction(null);setReason('');setNotes('');await qc.invalidateQueries({queryKey:[scope,'order-docs',row.id]});await qc.invalidateQueries({queryKey:[scope,'order-versions',row.id]});onSaved();}catch(next){setError(next);}finally{setBusy(false);}}
 return <section className="contract-panel">
  <div className="panel-title"><div><span className="eyebrow">{t('contractFirst')}</span><h3>{t('contractDetails')}</h3></div><Status value={status}/></div>
  {notice&&<div className="notice" role="status">{notice}</div>}
  <dl className="contract-meta">
   <div><dt>{t('contractReference')}</dt><dd>{row.contract_reference??'—'}</dd></div>
   <div><dt>{t('contractSignedBy')}</dt><dd>{row.contract_signed_by??'—'}</dd></div>
   <div><dt>{t('customerType')}</dt><dd>{t(row.customer_type==='wholesaler'?'orderTypeWholesaler':'orderTypeRetailer')}</dd></div>
   <div><dt>{t('versionLabel')}</dt><dd>{row.contract_version?`v${row.contract_version}`:'—'}</dd></div>
   <div><dt>{t('contractSubmittedAt')}</dt><dd>{stamp(row.contract_submitted_at,language)}</dd></div>
   <div><dt>{t('contractSubmittedBy')}</dt><dd>{row.contract_submitted_by?(row._people?.[row.contract_submitted_by]??`#${row.contract_submitted_by}`):'—'}</dd></div>
   <div><dt>{t('contractApprovedAt')}</dt><dd>{stamp(row.contract_approved_at,language)}</dd></div>
   <div><dt>{t('contractApprovedBy')}</dt><dd>{row.contract_approved_by?(row._people?.[row.contract_approved_by]??`#${row.contract_approved_by}`):'—'}</dd></div>
   <div><dt>{t('receiptStatus')}</dt><dd><Status value={row.receipt_status==='received'?'received':'receiptPending'}/></dd></div>
  </dl>
  {row.contract_terms&&<details className="contract-terms"><summary>{t('contractTerms')}</summary><p>{row.contract_terms}</p></details>}
  <div className="contract-document-head"><h4>{t('contractDocuments')}</h4><DynamicButton type="button" className="text-button" onClick={()=>onPreview()} disabled={!row.contract_file_count}><FileText size={15}/>{t('viewContract')}</DynamicButton></div>
  {docs.isPending?<Loading/>:docs.isError?<ErrorNotice error={docs.error}/>:!docs.data?.length?<p className="muted-line">{t('noDocuments')}</p>:<div className="document-list">{docs.data.map(item=><article key={item.id} className="document-row"><span className="document-icon"><FileText size={18}/></span><div><strong>{item.file_name}</strong><small>{item.kind==='contract'?t('documentContract'):t('documentSupporting')} · {mimeLabel(item.mime_type)} · {formatBytes(item.size_bytes)}{item.page_count?` · ${item.page_count} ${t(item.page_count===1?'documentPage':'documentPages')}`:''}</small></div><DynamicButton type="button" className="text-button" onClick={()=>onPreview(item.id)}>{t('viewContract')}</DynamicButton></article>)}</div>}
  {!!versions.data?.length&&<details className="contract-history"><summary><History size={16}/>{t('contractHistory')} ({versions.data.length})</summary>{versions.data.map(version=><article key={version.id} className="version-line"><strong>{t('versionLabel')} {version.version}</strong><Status value={version.status}/><span>{stamp(version.submitted_at,language)}</span>{version.amendment_reason&&<small>{version.amendment_reason}</small>}</article>)}</details>}
  {row.receipt_notes&&<p className="notice">{t('receiptNotes')}: {row.receipt_notes}</p>}
  {!!error&&<ErrorNotice error={error}/>}
  {action==='amend'&&<div className="contract-action-box">
   <p>{t('amendmentReasonHint')}</p>
   <Field label="amendmentReason"><textarea required minLength={5} maxLength={1000} value={reason} onChange={event=>setReason(event.target.value)}/></Field>
   <div className="row-actions"><DynamicButton type="button" onClick={()=>setAction(null)} disabled={busy}>{t('cancel')}</DynamicButton><DynamicButton type="button" className="primary" disabled={busy||reason.trim().length<5} onClick={()=>void run(()=>rpc('amend_order_contract',{p_id:row.id,p_reason:reason.trim()}),'amendmentRequested')}>{t('requestAmendment')}</DynamicButton></div>
  </div>}
  {action==='receive'&&<div className="contract-action-box">
   <p>{t('confirmReceiptHint')}</p>
   <Field label="receiptNotes"><textarea maxLength={2000} value={notes} onChange={event=>setNotes(event.target.value)}/></Field>
   <div className="row-actions"><DynamicButton type="button" onClick={()=>setAction(null)} disabled={busy}>{t('cancel')}</DynamicButton><DynamicButton type="button" className="primary" disabled={busy} onClick={()=>void run(()=>rpc('confirm_order_receipt',{p_id:row.id,p_notes:notes.trim()||null}),'orderReceived')}>{t('confirmReceiptAction')}</DynamicButton></div>
  </div>}
  <div className="contract-panel-actions">
   {draftEditable&&onEdit&&<DynamicButton type="button" className="primary" onClick={onEdit}><PenLine size={16}/>{t('contractDetails')}</DynamicButton>}
   {canAmend&&action==null&&<DynamicButton type="button" onClick={()=>setAction('amend')}><PenLine size={16}/>{t('requestAmendment')}</DynamicButton>}
   {canReceive&&action==null&&<DynamicButton type="button" className="primary" onClick={()=>setAction('receive')}><PackageCheck size={16}/>{t('confirmReceipt')}</DynamicButton>}
   {row.status==='pending'&&status==='submitted'&&<p className="doc-private-hint"><Lock size={14}/>{t('contractLockedHint')}</p>}
  </div>
 </section>;
}

export function OrderReviewContract({row,scope,onPreview}:{row:Row;scope:string;onPreview:(documentId?:number)=>void}){
 const {t}=usePreferences();const docs=useOrderDocuments(Number(row.id),scope);
 return <section className="contract-review-summary">
  <ContractSummary row={row} onOpen={onPreview}/>
  {docs.isPending?<Loading/>:docs.isError?<ErrorNotice error={docs.error}/>:<div className="review-document-list">{docs.data?.filter(item=>item.kind==='contract').map(item=><DynamicButton type="button" key={item.id} className="review-document" onClick={()=>onPreview(item.id)}><FileText size={17}/><span>{item.file_name}</span><small>{formatBytes(item.size_bytes)}{item.page_count?` · ${item.page_count} ${t('documentPages')}`:''}</small></DynamicButton>)}</div>}
 </section>;
}

function ProductPicker({products,value,disabled,label,searchLabel,priceLabel,wholesaleLabel,emptyLabel,selectedPrice,onChange}:{products:Row[];value:string;disabled:boolean;label:string;searchLabel:string;priceLabel:string;wholesaleLabel:string;emptyLabel:string;selectedPrice:string;onChange:(id:string)=>void}){
 const [open,setOpen]=useState(false);const [search,setSearch]=useState('');
 const selected=products.find(product=>String(product.product_id)===value);
 const query=search.trim().toLocaleLowerCase();
 const visible=products.filter(product=>[product.sku,product.category,product.capacity,product.fragrance,product.barcode].some(part=>String(part??'').toLocaleLowerCase().includes(query)));
 const productName=(product:Row)=>[product.category,product.capacity,product.fragrance].filter(Boolean).join(' · ');
 return <div className="order-product-picker">
  <DynamicButton type="button" className="order-product-trigger" disabled={disabled} aria-expanded={open} onClick={()=>setOpen(current=>!current)}>
   <span className="order-product-icon"><Package size={19}/></span><span className="order-product-trigger-copy"><strong>{selected?productName(selected):label}</strong><small>{selected?`${selected.sku||`#${selected.product_id}`} · ${priceLabel}: ${selectedPrice||'—'}`:label}</small></span><ChevronDown size={17}/>
  </DynamicButton>
  {open&&<div className="order-product-menu"><label className="order-product-search"><Search size={16}/><input autoFocus value={search} onChange={event=>setSearch(event.target.value)} placeholder={searchLabel}/><span>{visible.length}</span></label>
   <div className="order-product-options">{visible.length?visible.map(product=><DynamicButton type="button" key={String(product.product_id)} className={`order-product-option ${String(product.product_id)===value?'selected':''}`} onClick={()=>{onChange(String(product.product_id));setOpen(false);setSearch('');}}>
    <span className="order-product-avatar"><Package size={17}/></span><span className="order-product-option-copy"><strong>{productName(product)}</strong><small>{product.sku||`#${product.product_id}`}{product.barcode?` · ${product.barcode}`:''}</small></span><span className="order-product-prices"><strong>{priceLabel}: {Number(product.retail_bottle??0).toLocaleString()}</strong><small>{wholesaleLabel}: {Number(product.wholesale_bottle??0).toLocaleString()}</small></span>
   </DynamicButton>):<p className="order-product-empty">{emptyLabel}</p>}</div>
  </div>}
 </div>;
}

export function OrderEditor({scope,profile,row,onClose,onSaved}:{scope:string;profile:Profile;row:Row|null;onClose:()=>void;onSaved:()=>void}){
 const {t,language}=usePreferences();const qc=useQueryClient();
 const [localSeed]=useState(()=>readLocalOrderDraft(profile.id,row));
 const [clientId,setClientId]=useState(String(row?.client_id??localSeed?.clientId??''));const [customerType,setCustomerType]=useState(String(row?.customer_type??localSeed?.customerType??'retailer'));
 const [dueDate,setDueDate]=useState(String(row?.due_date??localSeed?.dueDate??''));const [lines,setLines]=useState(localSeed?.lines??[{product_id:'',quantity:'1',unit:'bottle',unit_price:'',auto:true}]);
 const [customerTypeTouched,setCustomerTypeTouched]=useState(!!row?.customer_type);
 const [draftId,setDraftId]=useState<number|null>(row?.status==='draft'&&row?.id?Number(row.id):localSeed?.draftId??null);
 const [orderStatus,setOrderStatus]=useState(String(row?.status??(localSeed?.draftId?'draft':'draft')));const [contractStatus,setContractStatus]=useState(String(row?.contract_status??'draft'));
 const [reference,setReference]=useState(String(row?.contract_reference??''));const [signedBy,setSignedBy]=useState(String(row?.contract_signed_by??''));const [terms,setTerms]=useState(String(row?.contract_terms??''));
 const [busy,setBusy]=useState(false);const [autoSaving,setAutoSaving]=useState(false);const autoSavedSignature=useRef('');const [error,setError]=useState<unknown>();const [notice,setNotice]=useState('');
 const [reviewOpen,setReviewOpen]=useState(false);const [confirmed,setConfirmed]=useState(false);
 const [pending,setPending]=useState<PendingUpload[]>([]);const [removeId,setRemoveId]=useState<number|null>(null);const [previewId,setPreviewId]=useState<number|null>(null);const [previewOpen,setPreviewOpen]=useState(false);
 const items=useQuery({queryKey:[scope,'order-edit-items',row?.id],enabled:!!row?.id,queryFn:async()=>{const {data,error}=await supabase!.from('order_items').select('product_id,quantity,paid_quantity,unit,unit_price').eq('order_id',row!.id).order('id');if(error)throw new Error(error.message);return data as Row[];}});
 useEffect(()=>{if(items.data?.length)setLines(items.data.map(item=>({product_id:String(item.product_id),quantity:String(item.paid_quantity??item.quantity),unit:String(item.unit),unit_price:String(item.unit_price),auto:false})));},[items.data]);
 const priceBook=useQuery({queryKey:[scope,'quotation-book'],queryFn:async()=>{const {data,error}=await supabase!.rpc('product_price_book');if(error)throw new Error(error.message);return data as Row[];}});
 const promotions=useQuery({queryKey:[scope,'sales-promotions'],queryFn:async()=>{const {data,error}=await supabase!.from('sales_promotions').select('*').eq('active',true);if(error)throw new Error(error.message);return data as Row[];}});
 const bookedPrice=(product:string,type:string,unit:string):string=>{const row=(priceBook.data??[]).find(entry=>String(entry.product_id)===product);const prefix=type==='wholesaler'?'wholesale':'retail';const value=row?.[`${prefix}_${unit}`];return value==null?'':String(value);};
 useEffect(()=>{if(!priceBook.data?.length)return;setLines(current=>{let changed=false;const next=current.map(line=>{if(!line.auto||!line.product_id)return line;const price=bookedPrice(line.product_id,customerType,line.unit);if(price===line.unit_price)return line;changed=true;return {...line,unit_price:price};});return changed?next:current;});},[priceBook.data,customerType]);
 const docs=useOrderDocuments(draftId,scope);const versions=useOrderVersions(draftId,scope);
 const client=useQuery({queryKey:[scope,'client-name',clientId],enabled:/^\d+$/.test(clientId),queryFn:async()=>{const {data,error}=await supabase!.from('clients').select('id,name,customer_segment').eq('id',Number(clientId)).limit(1);if(error)throw new Error(error.message);return data?.[0] as Row|undefined;}});
 const activeOffer=(line:{product_id:string;unit:string;quantity:string})=>{const today=nairobiDate();return (promotions.data??[]).filter(p=>(!p.product_id||String(p.product_id)===line.product_id)&&(!p.customer_segment||p.customer_segment===client.data?.customer_segment)&&p.unit===line.unit&&String(p.starts_on)<=today&&String(p.ends_on)>=today).sort((a,b)=>Number(!!b.product_id)-Number(!!a.product_id))[0];};
 useEffect(()=>{if(row?.id||customerTypeTouched)return;const segment=String(client.data?.customer_segment??'');if(!segment)return;const next=['distributor','key_account','wholesale','wholesaler'].includes(segment)?'wholesaler':'retailer';setCustomerType(next);setLines(current=>current.map(line=>line.auto&&line.product_id?{...line,unit_price:bookedPrice(line.product_id,next,line.unit)}:line));},[client.data?.customer_segment,row?.id,customerTypeTouched]);
 const editorKey=useRef<{body:string;key:string}|null>(null);const submitKey=useRef(crypto.randomUUID());
 const contractDocs=useMemo(()=>docs.data?.filter(item=>item.kind==='contract')??[],[docs.data]);
 const supportingDocs=useMemo(()=>docs.data?.filter(item=>item.kind!=='contract')??[],[docs.data]);
 const editable=orderStatus==='draft'&&['draft','amendment_required'].includes(contractStatus);
 const contractSubmitted=contractStatus==='submitted';
 const moneyValid=(value:string)=>{try{return cents(value)>=1n;}catch{return false;}};
 const validLines=lines.length>0&&lines.every(line=>!!line.product_id&&Number(line.quantity)>=1&&Number(line.quantity)<=100000&&moneyValid(line.unit_price));
 const contractValuesValid=reference.trim().length>=3&&signedBy.trim().length>=2&&terms.trim().length>=20;
 const missing=useMemo(()=>{
  const result:string[]=[];if(!clientId)result.push('missingClient');if(!validLines)result.push('missingOrderLines');
  if(reference.trim().length<3)result.push('contractReferenceRequired');if(signedBy.trim().length<2)result.push('contractSignedByRequired');
  if(terms.trim().length<20)result.push('contractTermsRequired');if(draftId&&!docs.isPending&&contractDocs.length===0)result.push('contractDocumentRequired');
  return result;
 },[clientId,validLines,reference,signedBy,terms,draftId,docs.isPending,contractDocs.length]);
 let total='—';try{total=decimal(lines.reduce((sum,line)=>sum+cents(lineTotal(line.unit_price,Number(line.quantity||0))),0n));}catch{/* incomplete line */}
 function addFiles(files:FileList|null,kind:'contract'|'supporting'){if(!files?.length)return;if(!draftId){setNotice(t('orderDraftHint'));return;}for(const file of Array.from(files)){try{validateDocument(file);}catch(next){setError(next);continue;}const item:PendingUpload={id:crypto.randomUUID(),kind,file,path:'',stage:'preparing',progress:0};setPending(current=>[...current,item]);void processUpload(item);}}
 async function processUpload(item:PendingUpload){const update=(patch:Partial<PendingUpload>)=>setPending(current=>current.map(entry=>entry.id===item.id?{...entry,...patch}:entry));try{
  let prepared=item.prepared;if(!prepared){update({stage:'preparing'});prepared=await prepareDocument(item.file);}
  const path=item.path||`orders/${draftId}/${item.id}.${documentExtension(prepared.type)}`;
  update({prepared,path,stage:'uploading'});
  if(!item.uploaded){await uploadPrivate(path,prepared,progress=>update({progress}));}
  update({uploaded:true,stage:'saving'});
  await rpc('add_order_document',{p_key:item.id,p_id:draftId,p_kind:item.kind,p_path:path,p_name:prepared.name||item.file.name,p_mime:prepared.type,p_size:prepared.size,p_pages:prepared.type.startsWith('image/')?1:null});
  await qc.invalidateQueries({queryKey:[scope,'order-docs',draftId]});
  setPending(current=>current.filter(entry=>entry.id!==item.id));
 }catch(next){update({stage:'error',error:next});}}
 const draftSignature=()=>JSON.stringify({client:Number(clientId),due:dueDate||null,customer_type:customerType,items:lines.map(line=>({product_id:Number(line.product_id),quantity:Number(line.quantity),unit:line.unit,unit_price:line.unit_price}))});
 async function persistOrder(){if(!clientId)throw new Error('missingClient');if(!validLines)throw new Error('missingOrderLines');const payload={p_id:draftId,p_client:Number(clientId),p_due:dueDate||null,p_customer_type:customerType,p_items:lines.map(line=>({product_id:Number(line.product_id),quantity:Number(line.quantity),unit:line.unit,unit_price:line.unit_price}))};const body=JSON.stringify(payload);if(!editorKey.current||editorKey.current.body!==body)editorKey.current={body,key:crypto.randomUUID()};const id=await rpc<number>('save_order_draft',{...payload,p_key:editorKey.current.key});setDraftId(id);return id;}
 useEffect(()=>{if(row?.id)return;const key=`charm-order-entry-${profile.id}`;if(!clientId&&!lines.some(line=>line.product_id)&&!draftId){localStorage.removeItem(key);return;}localStorage.setItem(key,JSON.stringify({draftId,clientId,customerType,dueDate,lines}));},[row?.id,draftId,profile.id,clientId,customerType,dueDate,lines]);
 const signature=validLines&&clientId?draftSignature():'';
 useEffect(()=>{if(!editable||!signature||busy||autoSaving||pending.length||signature===autoSavedSignature.current)return;const timer=window.setTimeout(()=>{setAutoSaving(true);setError(undefined);void persistOrder().then(()=>{autoSavedSignature.current=signature;setNotice(t('draftSaved'));void qc.invalidateQueries({queryKey:[scope,'records','orders']});}).catch(next=>setError(next)).finally(()=>setAutoSaving(false));},1100);return()=>window.clearTimeout(timer);},[editable,signature,busy,autoSaving,pending.length,profile.id,scope,t,qc]);
 async function saveDraft(){setBusy(true);setError(undefined);setNotice('');try{const id=await persistOrder();autoSavedSignature.current=draftSignature();editorKey.current={body:JSON.stringify({p_id:id,p_client:Number(clientId),p_due:dueDate||null,p_customer_type:customerType,p_items:lines.map(line=>({product_id:Number(line.product_id),quantity:Number(line.quantity),unit:line.unit,unit_price:line.unit_price}))}),key:editorKey.current!.key};setNotice(t('draftSaved'));await qc.invalidateQueries({queryKey:[scope,'order-docs',id]});await qc.invalidateQueries({queryKey:[scope,'records','orders']});}catch(next){setError(next);}finally{setBusy(false);}}
 async function submitContract(){if(missing.length){setError(new Error('contractIncomplete'));setReviewOpen(true);return;}if(!confirmed){setError(new Error('contractConfirmationRequired'));return;}setBusy(true);setError(undefined);try{const id=await persistOrder();await rpc('submit_order_contract',{p_key:submitKey.current,p_id:id,p_confirm:true});const fresh=await fetchOrderStatus(id);setContractStatus(String(fresh?.contract_status??'submitted'));setOrderStatus(String(fresh?.status??'draft'));setReviewOpen(false);setConfirmed(false);setNotice(t('contractSubmittedNotice'));await qc.invalidateQueries({queryKey:[scope,'order-docs',id]});await qc.invalidateQueries({queryKey:[scope,'order-versions',id]});}catch(next){setError(next);}finally{setBusy(false);}}
 async function submitOrder(){setBusy(true);setError(undefined);try{const id=await persistOrder();await rpc('submit_order_draft',{p_id:id});localStorage.removeItem(`charm-order-entry-${profile.id}`);setOrderStatus('pending');onSaved();}catch(next){setError(next);}finally{setBusy(false);}}
 async function removeDocument(id:number){setBusy(true);setError(undefined);try{await rpc('remove_order_document',{p_id:draftId,p_document_id:id});setRemoveId(null);await qc.invalidateQueries({queryKey:[scope,'order-docs',draftId]});}catch(next){setError(next);}finally{setBusy(false);}}
 return <Dialog title={draftId?`${t('orders')} · #${draftId}`:t('create')} onClose={onClose}>
  <form noValidate onSubmit={event=>{event.preventDefault();if(editable)void saveDraft();}}>
   <ol className="order-steps"><li className="active">{t('orderStepDetails')}</li></ol>
   <p className="notice">{t('orderSubmissionHint')}</p>
   <section className="order-step-section"><h3><span>1</span>{t('orderStepDetails')}</h3>
    <Field label="clientSearch"><Lookup kind="clients" scope={scope} value={clientId} onChange={setClientId} label="clientSearch" required/></Field>
    <div className="form-grid"><Field label="customerType"><select disabled={!editable} value={customerType} onChange={event=>{const next=event.target.value;setCustomerTypeTouched(true);setCustomerType(next);setLines(current=>current.map(line=>line.auto&&line.product_id?{...line,unit_price:bookedPrice(line.product_id,next,line.unit)}:line));}}><option value="retailer">{t('orderTypeRetailer')}</option><option value="wholesaler">{t('orderTypeWholesaler')}</option></select></Field><Field label="due_date"><input type="date" disabled={!editable} value={dueDate} onChange={event=>setDueDate(event.target.value)}/></Field></div>
    <h3 className="inline-heading">{t('items')}</h3>
    {lines.map((line,index)=><div className="order-line" key={index}>
     <Field label="product_id"><ProductPicker products={priceBook.data??[]} value={line.product_id} disabled={!editable} label={t("productSearch")} searchLabel={t("search")} priceLabel={t("price")} wholesaleLabel={t("wholesalePrice")} emptyLabel={t("noProductsFound")} selectedPrice={bookedPrice(line.product_id,customerType,line.unit)} onChange={value=>setLines(current=>current.map((item,itemIndex)=>itemIndex===index?{...item,product_id:value,unit_price:item.auto?bookedPrice(value,customerType,item.unit):item.unit_price}:item))}/></Field>
     <div className="form-grid">{(['quantity','unit','unit_price'] as const).map(key=><Field key={key} label={key}>{key==='unit'?<select disabled={!editable} value={line[key]} onChange={event=>{const next=event.target.value;setLines(current=>current.map((item,itemIndex)=>itemIndex===index?{...item,unit:next,unit_price:item.auto?bookedPrice(item.product_id,customerType,next):item.unit_price}:item));}}><option value="bottle">{t('bottle')}</option><option value="carton">{t('cartonUnit')}</option></select>:<input required disabled={!editable} type="number" min={key==='quantity'?1:.01} max={key==='quantity'?100000:999999999999} step={key==='quantity'?1:.01} value={line[key]} onChange={event=>setLines(current=>current.map((item,itemIndex)=>itemIndex===index?{...item,[key]:event.target.value,auto:key==='unit_price'?false:item.auto}:item))}/>}</Field>)}</div>
     {line.auto&&!!line.unit_price&&<small className="muted-line">{t('priceBookApplied')}</small>}{(()=>{const offer=activeOffer(line);const free=offer?Math.floor(Number(line.quantity)/Number(offer.buy_quantity))*Number(offer.free_quantity):0;return free>0?<small className="order-promotion-note">{offer.name}: {free} {t('free')} · included on the invoice</small>:null;})()}
     {lines.length>1&&<DynamicButton type="button" className="text-button" disabled={!editable} onClick={()=>setLines(current=>current.filter((_,itemIndex)=>itemIndex!==index))}>{t('remove')}</DynamicButton>}
    </div>)}
    <DynamicButton type="button" disabled={!editable||lines.length>=100} onClick={()=>setLines(current=>[...current,{product_id:'',quantity:'1',unit:'bottle',unit_price:'',auto:true}])}>{t('addLine')}</DynamicButton>
    <p className="muted-line">{t('priceBookOverrideHint')}</p>
    <p className="order-total">{t('total')}: {total}</p>
   </section>
   {false&&<><section className="order-step-section"><h3><span>2</span>{t('orderStepContract')}</h3>
    <div className="form-grid"><Field label="contractReference"><input required disabled={!editable} minLength={3} maxLength={120} value={reference} onChange={event=>setReference(event.target.value)}/><small>{t('contractReferenceHint')}</small></Field><Field label="contractSignedBy"><input required disabled={!editable} minLength={2} maxLength={200} value={signedBy} onChange={event=>setSignedBy(event.target.value)}/><small>{t('contractSignedByHint')}</small></Field></div>
    <Field label="contractTerms"><textarea required disabled={!editable} minLength={20} maxLength={20000} value={terms} onChange={event=>setTerms(event.target.value)}/><small>{t('contractTermsHint')}</small></Field>
   </section>
   <section className="order-step-section"><h3><span>3</span>{t('orderStepDocuments')}</h3>
    <p className="muted-line">{t('documentTypesHint')}</p>
    {!draftId&&<p className="notice">{t('orderSubmissionHint')}</p>}
    {contractSubmitted&&<p className="notice"><Lock size={14}/>{t('contractLockedHint')}</p>}
    {editable&&draftId&&<div className="document-uploaders">
     <label className={`doc-button ${busy?'disabled':''}`}><Camera size={18}/><span>{t('captureWithCamera')}</span><input className="sr-only" type="file" accept="image/*" capture="environment" disabled={busy} onChange={event=>{addFiles(event.target.files,'contract');event.target.value='';}}/></label>
     <Field label="addContractDocument"><input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={busy} onChange={event=>{addFiles(event.target.files,'contract');event.target.value='';}}/></Field>
    </div>}
    <small className="muted-line">{t('cameraHint')}</small>
    {!!pending.length&&<div className="pending-uploads">{pending.map(item=><article key={item.id} className={`pending-upload ${item.stage}`}><div><strong>{item.file.name}</strong><small>{item.stage==='preparing'?t('documentCompressing'):item.stage==='saving'?t('documentSaving'):item.stage==='error'?t('documentFailed'):t('documentUploading')}</small></div>{item.stage==='error'?<DynamicButton type="button" onClick={()=>void processUpload(item)}>{t('retryUpload')}</DynamicButton>:<div className="upload-progress"><span style={{width:`${item.stage==='saving'?100:item.progress}%`}}/></div>}{!!item.error&&<ErrorNotice error={item.error}/>}</article>)}</div>}
    <div className="document-list">{contractDocs.map(item=><article key={item.id} className="document-row"><span className="document-icon"><FileText size={18}/></span><div><strong>{item.file_name}</strong><small>{t('documentContract')} · {mimeLabel(item.mime_type)} · {formatBytes(item.size_bytes)}{item.page_count?` · ${item.page_count} ${t('documentPages')}`:''}</small></div><DynamicButton type="button" className="text-button" onClick={()=>{setPreviewId(item.id);setPreviewOpen(true);}}>{t('viewContract')}</DynamicButton>{editable&&(removeId===item.id?<><DynamicButton type="button" className="text-button danger" disabled={busy} onClick={()=>void removeDocument(item.id)}>{t('removeDocument')}</DynamicButton><DynamicButton type="button" className="text-button" onClick={()=>setRemoveId(null)}>{t('cancel')}</DynamicButton></>:<DynamicButton type="button" className="text-button" disabled={busy} onClick={()=>setRemoveId(item.id)}><Trash2 size={14}/>{t('removeDocument')}</DynamicButton>)}</article>)}</div>
    {!!supportingDocs.length&&<><h4>{t('supportingDocuments')}</h4><div className="document-list">{supportingDocs.map(item=><article key={item.id} className="document-row"><span className="document-icon"><FileText size={18}/></span><div><strong>{item.file_name}</strong><small>{t('documentSupporting')} · {mimeLabel(item.mime_type)} · {formatBytes(item.size_bytes)}</small></div><DynamicButton type="button" className="text-button" onClick={()=>{setPreviewId(item.id);setPreviewOpen(true);}}>{t('details')}</DynamicButton>{editable&&(removeId===item.id?<DynamicButton type="button" className="text-button danger" disabled={busy} onClick={()=>void removeDocument(item.id)}>{t('removeDocument')}</DynamicButton>:<DynamicButton type="button" className="text-button" disabled={busy} onClick={()=>setRemoveId(item.id)}><Trash2 size={14}/>{t('removeDocument')}</DynamicButton>)}</article>)}</div></>}
   </section>
   </>}{false&&reviewOpen&&<section className="order-step-section contract-review-section"><h3><span>4</span>{t('orderStepReview')}</h3>
    {!!missing.length&&<div className="notice error" role="alert"><strong>{t('missingBeforeSubmit')}</strong><ul>{missing.map(key=><li key={key}>{t(key)}</li>)}</ul></div>}
    <dl className="contract-meta"><div><dt>{t('client_id')}</dt><dd>{client.data?.name??`#${clientId}`}</dd></div><div><dt>{t('customerType')}</dt><dd>{t(customerType==='wholesaler'?'orderTypeWholesaler':'orderTypeRetailer')}</dd></div><div><dt>{t('contractReference')}</dt><dd>{reference||'—'}</dd></div><div><dt>{t('contractSignedBy')}</dt><dd>{signedBy||'—'}</dd></div><div><dt>{t('documentFiles')}</dt><dd>{contractDocs.length}</dd></div></dl>
    <p className="contract-terms-read">{terms||'—'}</p>
    <label className="check-line"><input type="checkbox" checked={confirmed} onChange={event=>setConfirmed(event.target.checked)}/>{t('confirmContractSubmission')}</label>
    <div className="row-actions"><DynamicButton type="button" onClick={()=>setReviewOpen(false)} disabled={busy}>{t('cancel')}</DynamicButton><DynamicButton type="button" className="primary" disabled={busy||missing.length>0||!confirmed} onClick={()=>void submitContract()}>{busy?t('saving'):t('confirmSubmitContractAction')}</DynamicButton></div>
   </section>}
   {!!error&&<ErrorNotice error={error}/>}{!!notice&&<div className="notice" role="status">{notice}</div>}
   {!!versions.data?.length&&contractSubmitted&&<p className="doc-private-hint"><History size={14}/>{t('versionLabel')} {versions.data[0]?.version} · {t('contractSubmittedNotice')}</p>}
   <div className="dialog-actions">
    <DynamicButton type="button" onClick={onClose} disabled={busy}>{t('close')}</DynamicButton>
    {editable&&<DynamicButton type="button" disabled={busy||autoSaving} onClick={()=>void saveDraft()}>{autoSaving?(language==='zh'?'正在自动保存…':'Auto-saving…'):t(draftId?'saveDraftChanges':'saveDraft')}</DynamicButton>}
    
    {(editable||contractSubmitted)&&orderStatus==='draft'&&<DynamicButton type="button" className="primary" disabled={busy||autoSaving} onClick={()=>void submitOrder()}><Check size={16}/>{t('submitOrder')}</DynamicButton>}
   </div>
  </form>
  {previewOpen&&draftId&&<ContractPreview orderId={draftId} scope={scope} initialId={previewId} onClose={()=>setPreviewOpen(false)}/>}
 </Dialog>;
}
