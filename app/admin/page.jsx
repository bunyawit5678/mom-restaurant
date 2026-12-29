"use client";

import { useState, useEffect, useRef, useMemo, useSyncExternalStore } from "react";
import {
    listenToActiveOrders,
    listenToOrders,
    updateOrderStatus,
    updateOrder,
    listenToMenu,
    updateMenuAvailability,
    addMenuItem,
    updateMenuItem,
    deleteMenuItem,
    uploadMenuImage,
    listenToOptionGroups,
    addOptionGroup,
    updateOptionGroup,
    deleteOptionGroup
} from "@/lib/firestore";
import { generatePromptPayPayload } from "@/lib/promptpay";
import { CATEGORIES } from "@/data/menu";
import { signOutOwner } from "@/lib/auth";
import OwnerGate from "@/components/OwnerGate";

// Config
const PROMPTPAY_PHONE = "0637305219";
// ต้องตรงกับ app/menu/page.jsx, firestore.rules และ scripts/generateTableQR.js
const NUM_TABLES = 5;

function StatusBadge({ status }) {
    const map = {
        pending:   { label: "รอทำ",      bg: "#FEF3C7", text: "#D97706" },
        preparing: { label: "กำลังทำ",   bg: "#FFF7ED", text: "#EA580C" },
        ready:     { label: "พร้อมแล้ว", bg: "#D1FAE5", text: "#059669" },
        paid:      { label: "จ่ายแล้ว",  bg: "#D1FAE5", text: "#059669" },
        done:      { label: "ปิดแล้ว",   bg: "#F3F4F6", text: "#6B7280" },
    };
    const { label, bg, text } = map[status] || { label: "ว่าง", bg: "#F3F4F6", text: "#6B7280" };
    return (
        <span style={{ fontSize: '11px', fontWeight: 600, padding: '4px 10px', borderRadius: '12px', background: bg, color: text }}>
            {label}
        </span>
    );
}

function formatTime(ts) {
    if (!ts) return "—";
    const d = ts.toDate ? ts.toDate() : new Date(ts);
    return d.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" });
}

function mergeItems(orders) {
    const map = {};
    for (const order of orders) {
        for (const item of order.items ?? []) {
            if (map[item.name]) {
                map[item.name].qty += item.qty;
            } else {
                map[item.name] = { ...item };
            }
        }
    }
    return Object.values(map);
}

function PromptPayQR({ amount, phone }) {
    const canvasRef = useRef(null);

    useEffect(() => {
        if (!canvasRef.current) return;
        const payload = generatePromptPayPayload(phone, amount);

        const canvas = canvasRef.current;
        import("qrcode").then((QRCode) => {
            QRCode.toCanvas(canvas, payload, {
                width:  200,
                margin: 4,
                color: { dark: "#111111", light: "#EDE9FE" },
            });
        });
    }, [amount, phone]);

    return (
        <div style={{background:'#EDE9FE',borderRadius:'12px',padding:'16px',display:'flex',flexDirection:'column',alignItems:'center'}}>
            <canvas key={amount} ref={canvasRef} style={{borderRadius:'8px'}} />
            <p style={{marginTop:'8px',fontSize:'13px',color:'#7C3AED',fontWeight:600}}>สแกนเพื่อจ่าย ฿{amount.toLocaleString()}</p>
        </div>
    );
}

function validAmount(amount) {
    const value = Number(amount);
    return value > 0 && Number.isSafeInteger(Math.round(value * 100)) && value === Number(value.toFixed(2));
}

// 0 is allowed so that a cancelled order can still be closed
function canClose(amount) {
    return amount !== "" && (Number(amount) === 0 || validAmount(amount));
}

function confirmPaid(amount) {
    return window.confirm(Number(amount) === 0
        ? "ปิดบิลนี้โดยไม่เก็บเงินใช่ไหม?"
        : `ได้รับเงิน ฿${Number(amount).toLocaleString()} แล้วใช่ไหม?`);
}

async function changeStatus(orderId, status) {
    try {
        await updateOrderStatus(orderId, status);
    } catch (e) {
        console.error(e);
        window.alert("เปลี่ยนสถานะไม่ได้ ลองใหม่อีกครั้ง");
    }
}

function subscribeOnline(onChange) {
    window.addEventListener("online", onChange);
    window.addEventListener("offline", onChange);
    return () => {
        window.removeEventListener("online", onChange);
        window.removeEventListener("offline", onChange);
    };
}

function TakeawayPayment({ order }) {
    const [open, setOpen] = useState(false);
    const [amount, setAmount] = useState(order.total);
    return <div style={{marginTop:12}}>
        <button aria-expanded={open} onClick={() => setOpen(o => !o)}
            style={{width:"100%",minHeight:48,background:"#7C3AED",color:"white",border:"none",borderRadius:10,fontSize:16,fontWeight:700}}>เก็บเงิน</button>
        {open && <div style={{display:"flex",flexDirection:"column",gap:12,marginTop:12}}>
            <label style={{display:"flex",alignItems:"center",gap:8,fontSize:15,fontWeight:700}}>ยอดสุทธิ
                <input type="number" step="0.01" min="0" value={amount} onChange={e => setAmount(e.target.value)}
                    style={{flex:1,minWidth:0,padding:12,fontSize:24,fontWeight:700,color:"#7C3AED",border:"1px solid #E5E7EB",borderRadius:12,textAlign:"right",background:"white"}} /> ฿</label>
            <div style={{display:"flex",gap:8,justifyContent:"flex-end"}}>
                {[10, 15, 20].map(n => <button key={n} onClick={() => setAmount(a => (Number(a) || 0) + n)}
                    style={{minHeight:44,padding:"6px 16px",background:"white",color:"#374151",border:"1px solid #E5E7EB",borderRadius:20,fontSize:15,fontWeight:600}}>+{n}</button>)}
            </div>
            {validAmount(amount) && <PromptPayQR amount={Number(amount)} phone={PROMPTPAY_PHONE} />}
            {order.status === "ready" ? <button disabled={!canClose(amount)}
                style={{background:"#065F46",color:"white",border:"none",padding:16,borderRadius:10,width:"100%",fontSize:16,fontWeight:700}}
                onClick={async () => {
                    if (!confirmPaid(amount)) return;
                    try { await updateOrder(order.id, {total:Number(amount),status:"done"}); }
                    catch { alert("ปิดบิลไม่สำเร็จ กรุณาตรวจการเชื่อมต่อ"); }
                }}>รับเงินและส่งมอบแล้ว ✓</button>
                : <div style={{fontSize:14,color:"#374151"}}>อาหารเสร็จแล้วกด พร้อมแล้ว ก่อน จึงจะปิดบิลได้</div>}
        </div>}
    </div>;
}

function OrderNote({ children }) {
    return children ? <div style={{background:"#FFEDD5",color:"#7C2D12",border:"2px solid #F97316",borderRadius:8,padding:8,margin:"4px 0",
        fontSize:15,whiteSpace:"pre-wrap",overflowWrap:"anywhere",fontWeight:700}}>📝 {children}</div> : null;
}

function TableModal({ tableNum, orders, onClose, onClear }) {
    const grandTotal = orders.reduce((s, o) => s + (o.total ?? 0), 0);


    const [customTotal, setCustomTotal] = useState(grandTotal);

    useEffect(() => {
        setCustomTotal(grandTotal);
    }, [grandTotal]);

    const [saving, setSaving] = useState(false);

    async function handleClear() {
        if (!confirmPaid(customTotal)) return;
        setSaving(true);
        try {
            await onClear(Number(customTotal));
        } catch (e) {
            console.error(e);
            window.alert("ปิดบิลไม่สำเร็จ กรุณาตรวจการเชื่อมต่อ");
            setSaving(false);
        }
    }

    return (
        <>
            <div style={{position:'fixed',top:0,left:0,right:0,bottom:0,background:'rgba(0,0,0,0.5)',zIndex:40}} onClick={onClose} />
            <div style={{position:'fixed',bottom:0,left:0,right:0,background:'white',borderRadius:'20px 20px 0 0',zIndex:50,maxHeight:'90vh',display:'flex',flexDirection:'column'}}>
                <div style={{padding:'12px',display:'flex',justifyContent:'center'}}>
                    <div style={{width:'32px',height:'4px',background:'#E5E7EB',borderRadius:'2px',marginBottom:'4px'}} />
                </div>
                
                <div style={{padding:'0 16px 16px',display:'flex',alignItems:'center',justifyContent:'space-between'}}>
                    <h2 style={{fontSize:'17px',fontWeight:700,margin:0}}>โต๊ะ {tableNum}</h2>
                    <button onClick={onClose} style={{background:'none',border:'none',fontSize:'20px',color:'#6B7280'}}>✕</button>
                </div>
                
                <div style={{overflowY:'auto',flex:1,padding:'0 16px 24px'}}>
                    {/* Per-order breakdown with status buttons */}
                    {orders.map((order) => (
                        <div key={order.id} style={{marginBottom:'16px',border:'1px solid #F3F4F6',borderRadius:'12px',overflow:'hidden'}}>
                            <div style={{background:'#FAFAFA',padding:'8px 12px',display:'flex',alignItems:'center',justifyContent:'space-between'}}>
                                <div style={{display:'flex',alignItems:'center',gap:'8px'}}>
                                    <StatusBadge status={order.status} />
                                    {order.customerName && (
                                        <span style={{fontSize:'12px',color:'#6B7280'}}>สั่งโดย: {order.customerName}</span>
                                    )}
                                </div>
                                <div style={{display:'flex',gap:'6px'}}>
                                    {order.status === 'pending' && (
                                        <button onClick={() => changeStatus(order.id,'preparing')} style={{fontSize:'15px',minHeight:'44px',padding:'8px 16px',background:'#FFF7ED',color:'#EA580C',border:'1px solid #FDBA74',borderRadius:'8px',fontWeight:600,cursor:'pointer'}}>กำลังทำ</button>
                                    )}
                                    {order.status === 'preparing' && (
                                        <button onClick={() => changeStatus(order.id,'ready')} style={{fontSize:'15px',minHeight:'44px',padding:'8px 16px',background:'#D1FAE5',color:'#059669',border:'1px solid #6EE7B7',borderRadius:'8px',fontWeight:600,cursor:'pointer'}}>พร้อมแล้ว</button>
                                    )}
                                </div>
                            </div>
                            {(order.items ?? []).map((item, i) => (
                                <div key={i} style={{display:'flex',alignItems:'flex-start',justifyContent:'space-between',padding:'8px 12px',borderTop:'1px solid #F3F4F6'}}>
                                    <div style={{flex:1}}>
                                        <div style={{fontSize:'14px',fontWeight:500,color:'#111111'}}>{item.name}</div><OrderNote>{item.specialNote}</OrderNote>
                                        <div style={{fontSize:'13px',color:'#6B7280'}}>{item.qty} × ฿{item.price}</div>
                                        {item.selectedOptions && item.selectedOptions.length > 0 && (
                                            <div style={{fontSize:'12px',color:'#9CA3AF',marginTop:'2px'}}>
                                                {item.selectedOptions.map((o, j) => (
                                                    <span key={j}>{j > 0 ? ' · ' : '• '}
                                                        {o.choiceLabel || o.name}{(o.priceAdd || o.price || 0) > 0 ? ` +฿${o.priceAdd || o.price}` : ''}
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                    <div style={{fontSize:'14px',fontWeight:600,color:'#111111'}}>฿{item.qty * item.price}</div>
                                </div>
                            ))}
                            <OrderNote>{order.note}</OrderNote>
                        </div>
                    ))}
                    
                    <div style={{marginTop:'24px',marginBottom:'24px',display:'flex',flexDirection:'column',gap:'12px'}}>
                        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between'}}>
                            <span style={{fontSize:'15px',color:'#374151',fontWeight:600}}>ยอดชำระเบื้องต้น</span>
                            <span style={{fontSize:'16px',color:'#6B7280'}}>฿{grandTotal.toLocaleString()}</span>
                        </div>
                        <div style={{display:'flex',alignItems:'center',gap:'8px'}}>
                            <span style={{fontSize:'15px',color:'#111111',fontWeight:700,width:'80px'}}>ยอดสุทธิ</span>
                            <input 
                                type="number" 
                                step="0.01" value={customTotal}
                                onChange={e => {
                                    const val = e.target.value;
                                    if (val === '') {
                                        setCustomTotal('');
                                    } else {
                                        const num = Number(val);
                                        if (num >= 0) setCustomTotal(num);
                                    }
                                }}
                                style={{flex:1, minWidth:0, padding:'12px', fontSize:'24px', fontWeight:700, color:'#7C3AED', border:'1px solid #E5E7EB', borderRadius:'12px', textAlign:'right', outline:'none', background:'#FAFAFA'}} 
                            />
                            <span style={{fontSize:'20px',fontWeight:700,color:'#7C3AED'}}>฿</span>
                        </div>
                        <div style={{display:'flex',gap:'8px',justifyContent:'flex-end'}}>
                            <button onClick={() => setCustomTotal(prev => (Number(prev)||0) + 10)} style={{padding:'6px 16px', background:'#F3F4F6', color:'#374151', border:'1px solid #E5E7EB', borderRadius:'20px', fontSize:'13px', fontWeight:600, cursor:'pointer'}}>+10</button>
                            <button onClick={() => setCustomTotal(prev => (Number(prev)||0) + 15)} style={{padding:'6px 16px', background:'#F3F4F6', color:'#374151', border:'1px solid #E5E7EB', borderRadius:'20px', fontSize:'13px', fontWeight:600, cursor:'pointer'}}>+15</button>
                            <button onClick={() => setCustomTotal(prev => (Number(prev)||0) + 20)} style={{padding:'6px 16px', background:'#F3F4F6', color:'#374151', border:'1px solid #E5E7EB', borderRadius:'20px', fontSize:'13px', fontWeight:600, cursor:'pointer'}}>+20</button>
                        </div>
                    </div>
                    
                    {orders.length > 0 && validAmount(customTotal) && (
                        <div style={{display:'flex',justifyContent:'center',marginBottom:'24px'}}>
                            <PromptPayQR amount={Number(customTotal) || 0} phone={PROMPTPAY_PHONE} />
                        </div>
                    )}
                    
                    <div style={{display:'flex',flexDirection:'column',gap:'12px'}}>
                        <button disabled={saving || !canClose(customTotal)} onClick={handleClear} style={{width:'100%',padding:'16px',background:'#047857',color:'white',borderRadius:'12px',border:'none',fontWeight:700,fontSize:'16px'}}>{saving ? 'กำลังบันทึก...' : 'รับเงินแล้ว เคลียร์โต๊ะ'}</button>
                        <button onClick={onClose} style={{width:'100%',padding:'14px',background:'#F3F4F6',color:'#6B7280',borderRadius:'12px',border:'none',fontWeight:600,fontSize:'15px'}}>ปิด</button>
                    </div>
                </div>
            </div>
        </>
    );
}

function HistoryModal({ order, onClose }) {
    if (!order) return null;
    return (
        <>
            <div style={{position:'fixed',top:0,left:0,right:0,bottom:0,background:'rgba(0,0,0,0.5)',zIndex:40}} onClick={onClose} />
            <div style={{position:'fixed',bottom:0,left:0,right:0,background:'white',borderRadius:'20px 20px 0 0',zIndex:50,maxHeight:'85vh',display:'flex',flexDirection:'column'}}>
                <div style={{padding:'12px',display:'flex',justifyContent:'center'}}>
                    <div style={{width:'32px',height:'4px',background:'#E5E7EB',borderRadius:'2px',marginBottom:'4px'}} />
                </div>
                <div style={{padding:'0 16px 16px',display:'flex',alignItems:'center',justifyContent:'space-between'}}>
                    <div>
                        <h2 style={{fontSize:'17px',fontWeight:700,margin:0}}>{order.orderType === 'takeaway' ? `🛍️ คิวที่ ${order.queueNumber ?? '-'}` : `โต๊ะ ${order.table}`} <span style={{fontSize:'13px',fontWeight:400,color:'#6B7280',marginLeft:'8px'}}>{formatTime(order.createdAt)}</span></h2>
                        {order.customerName && <p style={{fontSize:'12px',color:'#6B7280',margin:'2px 0 0'}}>สั่งโดย: {order.customerName}</p>}
                    </div>
                    <button onClick={onClose} style={{background:'none',border:'none',fontSize:'20px',color:'#6B7280'}}>✕</button>
                </div>
                <div style={{overflowY:'auto',flex:1,padding:'0 16px 24px'}}>
                    {(order.items ?? []).map((item, i) => (
                        <div key={i} style={{display:'flex',alignItems:'flex-start',justifyContent:'space-between',padding:'8px 0',borderBottom:'1px solid #F3F4F6'}}>
                            <div style={{flex:1}}>
                                <div style={{fontSize:'14px',fontWeight:500,color:'#111111'}}>{item.name}</div><OrderNote>{item.specialNote}</OrderNote>
                                <div style={{fontSize:'13px',color:'#6B7280'}}>{item.qty} × ฿{item.price}</div>
                                {item.selectedOptions && item.selectedOptions.length > 0 && (
                                    <div style={{fontSize:'12px',color:'#9CA3AF',marginTop:'2px'}}>
                                        {item.selectedOptions.map((o, j) => (
                                            <span key={j}>{j > 0 ? ' · ' : '• '}
                                                {o.choiceLabel || o.name}{(o.priceAdd || o.price || 0) > 0 ? ` +฿${o.priceAdd || o.price}` : ''}
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>
                            <div style={{fontSize:'14px',fontWeight:600,color:'#111111'}}>฿{item.qty * item.price}</div>
                        </div>
                    ))}
                    <OrderNote>{order.note}</OrderNote>
                    <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginTop:'24px'}}>
                        <StatusBadge status={order.status} />
                        <span style={{fontSize:'20px',fontWeight:700,color:'#7C3AED'}}>฿{(order.total ?? 0).toLocaleString()}</span>
                    </div>
                </div>
            </div>
        </>
    );
}

const EMOJI_OPTIONS = ["🍛","🍲","🍝","🍜","🍚","🍳","🥘","🫕","🥗","💧","🧊","🍹","🥤"];

function OptionGroupModal({ group, onClose }) {
    const [name, setName] = useState(group ? group.name : "");
    const [options, setOptions] = useState(
        group && group.options && group.options.length > 0
            ? group.options.map(o => ({ ...o, available: o.available !== false }))
            : [{ name: "", price: 0, available: true }]
    );
    const [saving, setSaving] = useState(false);

    function handleAddOption() {
        setOptions([...options, { name: "", price: 0, available: true }]);
    }
    function handleRemoveOption(idx) {
        setOptions(options.filter((_, i) => i !== idx));
    }
    function handleOptionChange(idx, field, value) {
        const newOpts = [...options];
        newOpts[idx][field] = value;
        setOptions(newOpts);
    }
    async function handleSave(e) {
        e.preventDefault();
        if (!name.trim()) return;
        const validOptions = options
            .filter(o => o.name.trim())
            .map(o => ({ name: o.name.trim(), price: Number(o.price) || 0, available: o.available !== false }));
        if (validOptions.length === 0) return;
        setSaving(true);
        try {
            if (group) await updateOptionGroup(group.id, { name: name.trim(), options: validOptions });
            else await addOptionGroup({ name: name.trim(), options: validOptions });
            onClose();
        } finally {
            setSaving(false);
        }
    }
    async function handleDelete() {
        if (!group) return;
        if (!window.confirm("ต้องการลบกลุ่มตัวเลือกนี้หรือไม่?")) return;
        setSaving(true);
        await deleteOptionGroup(group.id);
        onClose();
    }

    return (
        <>
            <div style={{position:'fixed',top:0,left:0,right:0,bottom:0,background:'rgba(0,0,0,0.5)',zIndex:40}} onClick={!saving ? onClose : undefined} />
            <div style={{position:'fixed',bottom:0,left:0,right:0,background:'white',borderRadius:'20px 20px 0 0',zIndex:50,maxHeight:'90vh',display:'flex',flexDirection:'column'}}>
                <div style={{padding:'12px',display:'flex',justifyContent:'center'}}><div style={{width:'32px',height:'4px',background:'#E5E7EB',borderRadius:'2px',marginBottom:'4px'}} /></div>
                <div style={{padding:'0 16px 16px',display:'flex',alignItems:'center',justifyContent:'space-between'}}>
                    <h2 style={{fontSize:'17px',fontWeight:700,margin:0}}>{group ? "แก้ไขกลุ่มตัวเลือก" : "เพิ่มกลุ่มตัวเลือก"}</h2>
                    <button onClick={onClose} disabled={saving} style={{background:'none',border:'none',fontSize:'20px',color:'#6B7280'}}>✕</button>
                </div>
                <form onSubmit={handleSave} style={{overflowY:'auto',flex:1,padding:'0 16px 24px',display:'flex',flexDirection:'column',gap:'16px'}}>
                    <div>
                        <label style={{display:'block',fontSize:'13px',fontWeight:600,color:'#374151',marginBottom:'8px'}}>ชื่อกลุ่ม (เช่น เนื้อสัตว์พื้นฐาน) *</label>
                        <input type="text" value={name} onChange={e => setName(e.target.value)} required style={{width:'100%',borderRadius:'12px',padding:'12px',border:'1px solid #E5E7EB',fontSize:'15px',outline:'none'}} />
                    </div>
                    <div>
                        <label style={{display:'block',fontSize:'13px',fontWeight:600,color:'#374151',marginBottom:'8px'}}>ตัวเลือกย่อย</label>
                        {options.map((opt, i) => (
                            <div key={i} style={{display:'flex',gap:'8px',marginBottom:'8px',alignItems:'center'}}>
                                <input type="text" value={opt.name} onChange={e => handleOptionChange(i, 'name', e.target.value)} placeholder="ชื่อ (เช่น หมู)" style={{flex:2,borderRadius:'12px',padding:'12px',border:'1px solid #E5E7EB',fontSize:'15px',outline:'none'}} />
                                <input type="number" value={opt.price} onChange={e => handleOptionChange(i, 'price', e.target.value)} placeholder="+ราคา" style={{flex:1,borderRadius:'12px',padding:'12px',border:'1px solid #E5E7EB',fontSize:'15px',outline:'none'}} />
                                {/* Available toggle */}
                                <button
                                    type="button"
                                    onClick={() => handleOptionChange(i, 'available', opt.available !== false ? false : true)}
                                    title={opt.available !== false ? 'พร้อมขาย' : 'หมดชั่วคราว'}
                                    style={{width:'40px',height:'22px',borderRadius:'11px',background: opt.available !== false ? '#10B981' : '#D1D5DB',border:'none',position:'relative',flexShrink:0,cursor:'pointer',transition:'background 0.2s'}}
                                >
                                    <div style={{width:'18px',height:'18px',borderRadius:'9px',background:'white',position:'absolute',top:'2px',left: opt.available !== false ? '20px' : '2px',transition:'left 0.2s',boxShadow:'0 1px 3px rgba(0,0,0,0.15)'}} />
                                </button>
                                <button type="button" onClick={() => handleRemoveOption(i)} style={{width:'44px',borderRadius:'12px',border:'1px solid #EF4444',background:'#FEF2F2',color:'#EF4444',fontSize:'16px',cursor:'pointer',flexShrink:0}}>✕</button>
                            </div>
                        ))}
                        <button type="button" onClick={handleAddOption} style={{width:'100%',padding:'10px',background:'#F3F4F6',color:'#374151',borderRadius:'12px',border:'none',fontWeight:600,fontSize:'14px',marginTop:'4px'}}>+ เพิ่มตัวเลือก</button>
                    </div>
                    <div style={{paddingTop:'8px',display:'flex',gap:'12px'}}>
                        <button type="submit" disabled={saving} style={{flex:1,padding:'14px',background:'#7C3AED',color:'white',borderRadius:'12px',border:'none',fontWeight:600,fontSize:'15px'}}>บันทึก</button>
                        {group && <button type="button" onClick={handleDelete} disabled={saving} style={{padding:'14px',background:'#FEF2F2',color:'#EF4444',borderRadius:'12px',border:'none',fontWeight:600,fontSize:'15px'}}>ลบ</button>}
                    </div>
                </form>
            </div>
        </>
    );
}

function MenuItemFormModal({ onClose, optionGroups, editItem }) {
    const isEdit = !!editItem;
    const [name,       setName]       = useState(editItem?.name ?? "");
    const [price,      setPrice]      = useState(editItem?.price ?? "");
    const [category,   setCategory]   = useState(editItem?.category ?? "rice");
    const [emoji,      setEmoji]      = useState(editItem?.emoji ?? "🍛");
    const [description, setDescription] = useState(editItem?.description ?? "");
    const [available,  setAvailable]  = useState(editItem?.available ?? true);
    const [isRecommended, setIsRecommended] = useState(editItem?.isRecommended ?? false);
    const [imageFile,  setImageFile]  = useState(null);
    const [preview,    setPreview]    = useState(editItem?.imageUrl ?? null);
    const [saving,     setSaving]     = useState(false);
    const [uploadingImage, setUploadingImage] = useState(false);
    const [error,      setError]      = useState("");
    const [selectedGroupIds, setSelectedGroupIds] = useState(editItem?.optionGroupIds ?? []);
    const fileInputRef = useRef(null);

    // ── Inline options (item-level modifiers) ────────────────────────────────
    const [inlineOptions, setInlineOptions] = useState(() => {
        if (editItem?.options && editItem.options.length > 0) return editItem.options;
        return [];
    });

    function addOptionGroup() {
        const gid = `og_${Date.now()}`;
        setInlineOptions(prev => [...prev, {
            id: gid,
            label: '',
            required: false,
            type: 'radio',
            choices: [{ id: `c_${Date.now()}`, label: '', priceAdd: 0 }]
        }]);
    }
    function removeOptionGroup(gid) {
        setInlineOptions(prev => prev.filter(g => g.id !== gid));
    }
    function updateOptionGroup(gid, field, value) {
        setInlineOptions(prev => prev.map(g => g.id === gid ? { ...g, [field]: value } : g));
    }
    function addChoice(gid) {
        setInlineOptions(prev => prev.map(g => g.id === gid
            ? { ...g, choices: [...g.choices, { id: `c_${Date.now()}`, label: '', priceAdd: 0 }] }
            : g));
    }
    function removeChoice(gid, cid) {
        setInlineOptions(prev => prev.map(g => g.id === gid
            ? { ...g, choices: g.choices.filter(c => c.id !== cid) }
            : g));
    }
    function updateChoice(gid, cid, field, value) {
        setInlineOptions(prev => prev.map(g => g.id === gid
            ? { ...g, choices: g.choices.map(c => c.id === cid ? { ...c, [field]: value } : c) }
            : g));
    }

    function toggleOptionGroup(id) {
        setSelectedGroupIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
    }

    function handleFileChange(e) {
        const file = e.target.files?.[0];
        if (!file) return;
        setImageFile(file);
        setPreview(URL.createObjectURL(file));
    }

    async function handleSubmit(e) {
        e.preventDefault();
        if (!name.trim()) { setError("กรุณาใส่ชื่อเมนู"); return; }
        if (!price || isNaN(Number(price)) || Number(price) <= 0) { setError("กรุณาใส่ราคาที่ถูกต้อง"); return; }

        setSaving(true);
        setError("");

        try {
            const tempId = editItem?.id ?? `temp_${Date.now()}`;
            let imageUrl = editItem?.imageUrl ?? "";

            if (imageFile) {
                setUploadingImage(true);
                try {
                    imageUrl = await uploadMenuImage(imageFile, tempId);
                } catch (imgErr) {
                    console.error(imgErr);
                    setUploadingImage(false);
                    setError("อัปโหลดรูปภาพไม่สำเร็จ กรุณาลองใหม่");
                    setSaving(false);
                    return;
                }
                setUploadingImage(false);
            }

            const data = {
                name: name.trim(),
                price: Number(price),
                category,
                emoji,
                imageUrl,
                available,
                isRecommended,
                description: description.trim(),
                optionGroupIds: selectedGroupIds,
                options: inlineOptions.map(g => ({
                    id: g.id,
                    label: g.label.trim(),
                    required: g.required,
                    type: g.type,
                    choices: g.choices
                        .filter(c => c.label.trim())
                        .map(c => ({ id: c.id, label: c.label.trim(), priceAdd: Number(c.priceAdd) || 0, available: c.available !== false }))
                })).filter(g => g.label && g.choices.length > 0),
            };

            if (isEdit) {
                await updateMenuItem(editItem.id, data);
            } else {
                await addMenuItem({ ...data, sortOrder: Date.now() });
            }

            onClose();
        } catch (err) {
            console.error(err);
            setError("เกิดข้อผิดพลาด กรุณาลองใหม่");
        } finally {
            setSaving(false);
        }
    }

    async function handleDelete() {
        if (!editItem) return;
        if (!window.confirm(`ต้องการลบ "${editItem.name}" หรือไม่?`)) return;
        setSaving(true);
        try {
            await deleteMenuItem(editItem.id);
            onClose();
        } catch(err) {
            console.error(err);
            setError("ลบไม่สำเร็จ");
            setSaving(false);
        }
    }

    return (
        <>
            <div style={{position:'fixed',top:0,left:0,right:0,bottom:0,background:'rgba(0,0,0,0.5)',zIndex:40}} onClick={!saving ? onClose : undefined} />
            <div style={{position:'fixed',bottom:0,left:0,right:0,background:'white',borderRadius:'20px 20px 0 0',zIndex:50,maxHeight:'90vh',display:'flex',flexDirection:'column'}}>
                <div style={{padding:'12px',display:'flex',justifyContent:'center'}}>
                    <div style={{width:'32px',height:'4px',background:'#E5E7EB',borderRadius:'2px',marginBottom:'4px'}} />
                </div>
                <div style={{padding:'0 16px 16px',display:'flex',alignItems:'center',justifyContent:'space-between'}}>
                    <h2 style={{fontSize:'17px',fontWeight:700,margin:0}}>{isEdit ? 'แก้ไขเมนู' : 'เพิ่มเมนูใหม่'}</h2>
                    <button onClick={onClose} disabled={saving} style={{background:'none',border:'none',fontSize:'20px',color:'#6B7280'}}>✕</button>
                </div>
                
                <form onSubmit={handleSubmit} style={{overflowY:'auto',flex:1,padding:'0 16px 24px',display:'flex',flexDirection:'column',gap:'16px'}}>
                    <div>
                        <label style={{display:'block',fontSize:'13px',fontWeight:600,color:'#374151',marginBottom:'8px'}}>รูปภาพ</label>
                        <button type="button" onClick={() => fileInputRef.current?.click()} style={{width:'100%',height:'140px',borderRadius:'12px',border:'2px dashed #E5E7EB',background:'#FAFAFA',display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',position:'relative',overflow:'hidden',color:'#6B7280'}}>
                            {preview ? (
                                <img src={preview} alt="preview" style={{position:'absolute',top:0,left:0,width:'100%',height:'100%',objectFit:'cover'}} />
                            ) : (
                                <>
                                    <div style={{fontSize:'28px'}}>📷</div>
                                    <div style={{fontSize:'13px',marginTop:'6px'}}>แตะเพื่อเพิ่มรูป</div>
                                </>
                            )}
                        </button>
                        <input ref={fileInputRef} type="file" accept="image/png, image/jpeg, image/webp, image/*" style={{display:'none'}} onChange={handleFileChange} />
                    </div>

                    <div>
                        <label style={{display:'block',fontSize:'13px',fontWeight:600,color:'#374151',marginBottom:'8px'}}>Emoji</label>
                        <div style={{display:'flex',flexWrap:'wrap',gap:'8px'}}>
                            {EMOJI_OPTIONS.map((em) => (
                                <button key={em} type="button" onClick={() => setEmoji(em)} style={{fontSize:'20px',width:'44px',height:'44px',borderRadius:'12px',border: emoji === em ? '2px solid #7C3AED' : '1px solid #E5E7EB',background: emoji === em ? '#EDE9FE' : 'white',display:'flex',alignItems:'center',justifyContent:'center'}}>
                                    {em}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div>
                        <label style={{display:'block',fontSize:'13px',fontWeight:600,color:'#374151',marginBottom:'8px'}}>ชื่อเมนู *</label>
                        <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="เช่น ข้าวราดกะเพรา" style={{width:'100%',borderRadius:'12px',padding:'12px',border:'1px solid #E5E7EB',fontSize:'15px',outline:'none'}} />
                    </div>

                    <div>
                        <label style={{display:'block',fontSize:'13px',fontWeight:600,color:'#374151',marginBottom:'8px'}}>ราคา (บาท) *</label>
                        <input type="number" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="50" min="1" style={{width:'100%',borderRadius:'12px',padding:'12px',border:'1px solid #E5E7EB',fontSize:'15px',outline:'none'}} />
                    </div>

                    <div>
                        <label style={{display:'block',fontSize:'13px',fontWeight:600,color:'#374151',marginBottom:'8px'}}>หมวดหมู่ *</label>
                        <select value={category} onChange={(e) => setCategory(e.target.value)} style={{width:'100%',borderRadius:'12px',padding:'12px',border:'1px solid #E5E7EB',fontSize:'15px',outline:'none',background:'white'}}>
                            {Object.entries(CATEGORIES).map(([key, label]) => (
                                <option key={key} value={key}>{label}</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label style={{display:'block',fontSize:'13px',fontWeight:600,color:'#374151',marginBottom:'8px'}}>คำอธิบาย</label>
                        <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="คำอธิบายเมนู (ถ้ามี)" rows={2} style={{width:'100%',borderRadius:'12px',padding:'12px',border:'1px solid #E5E7EB',fontSize:'15px',outline:'none',resize:'none'}} />
                    </div>

                    <div style={{display:'flex',alignItems:'center',justifyContent:'space-between'}}>
                        <label style={{fontSize:'13px',fontWeight:600,color:'#374151'}}>สถานะ (เปิดขาย)</label>
                        <button type="button" onClick={() => setAvailable(v => !v)} style={{width:'44px',height:'24px',borderRadius:'12px',background: available ? '#7C3AED' : '#D1D5DB',border:'none',position:'relative',cursor:'pointer'}}>
                            <div style={{width:'20px',height:'20px',borderRadius:'10px',background:'white',position:'absolute',top:'2px',left: available ? '22px' : '2px',transition:'left 0.2s',boxShadow:'0 1px 3px rgba(0,0,0,0.1)'}} />
                        </button>
                    </div>

                    <label style={{display:'flex',alignItems:'center',gap:'10px',padding:'12px',border:'1px solid',borderColor: isRecommended ? '#F97316' : '#E5E7EB',borderRadius:'12px',background: isRecommended ? '#FFF7ED' : 'white',cursor:'pointer'}}>
                        <input
                            type="checkbox"
                            checked={isRecommended}
                            onChange={e => setIsRecommended(e.target.checked)}
                            style={{width:'18px',height:'18px',accentColor:'#F97316',flexShrink:0}}
                        />
                        <div>
                            <div style={{fontSize:'14px',fontWeight:600,color: isRecommended ? '#EA580C' : '#111111'}}>⭐ เมนูแนะนำ (Bestseller)</div>
                            <div style={{fontSize:'12px',color:'#6B7280',marginTop:'2px'}}>แสดงป้าย“⭐ แนะนำ” บนการ์ดเมนูสำหรับลูกค้า</div>
                        </div>
                    </label>

                    {/* ── Inline Options Builder ──────────────────────────────── */}
                    <div>
                        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:'10px'}}>
                            <label style={{fontSize:'13px',fontWeight:700,color:'#374151'}}>ตัวเลือกเพิ่มเติม</label>
                            <button type="button" onClick={addOptionGroup}
                                style={{fontSize:'12px',fontWeight:600,color:'#7C3AED',background:'#EDE9FE',border:'none',borderRadius:'8px',padding:'5px 12px',cursor:'pointer'}}>
                                + เพิ่มกลุ่ม
                            </button>
                        </div>

                        {inlineOptions.length === 0 && (
                            <div style={{textAlign:'center',padding:'18px',background:'#F9FAFB',borderRadius:'10px',border:'1px dashed #D1D5DB',fontSize:'13px',color:'#9CA3AF'}}>
                                ยังไม่มีตัวเลือก — กด &quot;+ เพิ่มกลุ่ม&quot; เพื่อเริ่ม
                            </div>
                        )}

                        {inlineOptions.map((group) => (
                            <div key={group.id} style={{background:'#F9FAFB',border:'1px solid #E5E7EB',borderRadius:'10px',padding:'14px',marginBottom:'10px'}}>
                                {/* Group header row */}
                                <div style={{display:'flex',gap:'8px',alignItems:'center',marginBottom:'10px',flexWrap:'wrap'}}>
                                    <input
                                        type="text"
                                        value={group.label}
                                        onChange={e => updateOptionGroup(group.id, 'label', e.target.value)}
                                        placeholder="ชื่อกลุ่ม เช่น ประเภทเนื้อ"
                                        style={{flex:1,minWidth:'120px',borderRadius:'8px',padding:'8px 10px',border:'1px solid #D1D5DB',fontSize:'14px',outline:'none',background:'white'}}
                                    />
                                    <select
                                        value={group.type}
                                        onChange={e => updateOptionGroup(group.id, 'type', e.target.value)}
                                        style={{borderRadius:'8px',padding:'8px 6px',border:'1px solid #D1D5DB',fontSize:'12px',outline:'none',background:'white',color:'#374151'}}
                                    >
                                        <option value="radio">เลือก 1 อย่าง</option>
                                        <option value="checkbox">เลือกได้หลายอย่าง</option>
                                    </select>
                                    <label style={{display:'flex',alignItems:'center',gap:'5px',fontSize:'12px',color:'#374151',cursor:'pointer',whiteSpace:'nowrap'}}>
                                        <input
                                            type="checkbox"
                                            checked={group.required}
                                            onChange={e => updateOptionGroup(group.id, 'required', e.target.checked)}
                                            style={{width:'15px',height:'15px',accentColor:'#EF4444'}}
                                        />
                                        <span style={{color: group.required ? '#EF4444' : '#6B7280',fontWeight: group.required ? 600 : 400}}>บังคับ</span>
                                    </label>
                                    <button type="button" onClick={() => removeOptionGroup(group.id)}
                                        style={{width:'30px',height:'30px',borderRadius:'8px',border:'1px solid #FCA5A5',background:'#FEF2F2',color:'#EF4444',fontSize:'14px',cursor:'pointer',flexShrink:0,display:'flex',alignItems:'center',justifyContent:'center'}}>
                                        🗑
                                    </button>
                                </div>

                                {/* Choices */}
                                <div style={{display:'flex',flexDirection:'column',gap:'6px'}}>
                                    {group.choices.map((choice) => (
                                        <div key={choice.id} style={{display:'flex',gap:'6px',alignItems:'center'}}>
                                            <input
                                                type="text"
                                                value={choice.label}
                                                onChange={e => updateChoice(group.id, choice.id, 'label', e.target.value)}
                                                placeholder="ชื่อตัวเลือก เช่น หมู"
                                                style={{flex:1,borderRadius:'8px',padding:'7px 10px',border:'1px solid #D1D5DB',fontSize:'13px',outline:'none',background:'white'}}
                                            />
                                            <span style={{fontSize:'12px',color:'#9CA3AF',flexShrink:0}}>+฿</span>
                                            <input
                                                type="number"
                                                value={choice.priceAdd}
                                                min="0"
                                                onChange={e => updateChoice(group.id, choice.id, 'priceAdd', e.target.value)}
                                                style={{width:'64px',borderRadius:'8px',padding:'7px 8px',border:'1px solid #D1D5DB',fontSize:'13px',outline:'none',background:'white',textAlign:'right'}}
                                            />
                                            {/* Available mini toggle */}
                                            <button type="button"
                                                onClick={() => updateChoice(group.id, choice.id, 'available', choice.available !== false ? false : true)}
                                                title={choice.available !== false ? 'พร้อมขาย — กดเพื่อปิด' : 'หมดชั่วคราว — กดเพื่อเปิด'}
                                                style={{width:'36px',height:'20px',borderRadius:'10px',background: choice.available !== false ? '#10B981' : '#D1D5DB',border:'none',position:'relative',flexShrink:0,cursor:'pointer',transition:'background 0.2s'}}
                                            >
                                                <div style={{width:'16px',height:'16px',borderRadius:'8px',background:'white',position:'absolute',top:'2px',left: choice.available !== false ? '18px' : '2px',transition:'left 0.2s',boxShadow:'0 1px 2px rgba(0,0,0,0.15)'}} />
                                            </button>
                                            <button type="button" onClick={() => removeChoice(group.id, choice.id)}
                                                style={{width:'28px',height:'28px',borderRadius:'8px',border:'1px solid #E5E7EB',background:'white',color:'#9CA3AF',fontSize:'14px',cursor:'pointer',flexShrink:0,display:'flex',alignItems:'center',justifyContent:'center'}}>
                                                ×
                                            </button>
                                        </div>
                                    ))}
                                </div>

                                <button type="button" onClick={() => addChoice(group.id)}
                                    style={{marginTop:'8px',width:'100%',padding:'7px',background:'white',border:'1px dashed #D1D5DB',borderRadius:'8px',fontSize:'12px',color:'#6B7280',cursor:'pointer',fontWeight:500}}>
                                    + เพิ่มตัวเลือก
                                </button>
                            </div>
                        ))}
                    </div>

                    {/* ── Legacy option groups (backward compat) ──────────────── */}
                    {optionGroups && optionGroups.length > 0 && (
                        <div>
                            <label style={{display:'block',fontSize:'13px',fontWeight:600,color:'#6B7280',marginBottom:'8px'}}>กลุ่มตัวเลือกแบบเก่า (Legacy)</label>
                            <div style={{display:'flex',flexDirection:'column',gap:'8px'}}>
                                {optionGroups.map((group) => (
                                    <label key={group.id} style={{display:'flex',alignItems:'center',gap:'8px',fontSize:'14px',color:'#111111'}}>
                                        <input type="checkbox" checked={selectedGroupIds.includes(group.id)} onChange={() => toggleOptionGroup(group.id)} style={{width:'18px',height:'18px',accentColor:'#7C3AED'}} />
                                        {group.name}
                                        <span style={{fontSize:'12px',color:'#6B7280'}}>({group.options.map(o => o.name).join(', ')})</span>
                                    </label>
                                ))}
                            </div>
                        </div>
                    )}

                    {error && <div style={{fontSize:'13px',fontWeight:600,color:'#EF4444',padding:'12px',background:'#FEF2F2',borderRadius:'8px'}}>{error}</div>}

                    <div style={{paddingTop:'8px',display:'flex',gap:'10px'}}>
                        <button type="submit" disabled={saving || uploadingImage} style={{flex:1,padding:'14px',background:'#7C3AED',color:'white',borderRadius:'12px',border:'none',fontWeight:600,fontSize:'15px',opacity: (saving || uploadingImage) ? 0.7 : 1}}>
                            {uploadingImage ? 'กำลังอัปโหลดรูป...' : (saving ? 'กำลังบันทึก...' : 'บันทึกเมนู')}
                        </button>
                        {isEdit && (
                            <button type="button" onClick={handleDelete} disabled={saving} style={{padding:'14px',background:'#FEF2F2',color:'#EF4444',borderRadius:'12px',border:'1px solid #FCA5A5',fontWeight:600,fontSize:'15px',whiteSpace:'nowrap'}}>ลบเมนู</button>
                        )}
                    </div>
                </form>
            </div>
        </>
    );
}

// Keep old name as alias for backward compat
function AddMenuModal({ onClose, optionGroups }) {
    return <MenuItemFormModal onClose={onClose} optionGroups={optionGroups} editItem={null} />;
}

function playBell(context) {
    for (const [delay, pitch] of [[0,880],[0.22,1175],[0.52,880],[0.74,1175]]) {
        const start = context.currentTime + delay;
        const tone = context.createOscillator();
        const volume = context.createGain();
        tone.frequency.value = pitch;
        volume.gain.setValueAtTime(0, start);
        volume.gain.linearRampToValueAtTime(0.32, start + 0.01);
        volume.gain.exponentialRampToValueAtTime(0.001, start + 0.35);
        tone.connect(volume).connect(context.destination);
        tone.start(start);
        tone.stop(start + 0.36);
    }
}

export default function AdminPage() {
    return <OwnerGate><Dashboard /></OwnerGate>;
}

function Dashboard() {
    const audio = useRef(null);
    const previousIds = useRef(null);
    const [soundOn, setSoundOn] = useState(false);

    async function enableSound() {
        try {
            const context = audio.current ??= new AudioContext();
            context.onstatechange = () => setSoundOn(context.state === "running");
            await context.resume();
            setSoundOn(context.state === "running");
            playBell(context);
        } catch {
            setSoundOn(false);
            alert("เปิดเสียงไม่ได้ กรุณาตรวจการตั้งค่าเสียงของเบราว์เซอร์");
        }
    }

    useEffect(() => () => {
        if (audio.current) {
            audio.current.onstatechange = null;
            audio.current.close();
            audio.current = null;
        }
    }, []);

    // Keep the screen on while sound is on: a sleeping phone does not chime.
    // The browser drops the lock whenever the page is hidden, so ask again.
    useEffect(() => {
        if (!soundOn) return;
        let lock = null;
        let stopped = false;
        async function keepAwake() {
            if (document.visibilityState !== "visible") return;
            try {
                const next = await navigator.wakeLock?.request("screen");
                if (stopped) next?.release();
                else lock = next;
            } catch (e) {
                console.warn("wake lock unavailable", e);
            }
        }
        keepAwake();
        document.addEventListener("visibilitychange", keepAwake);
        return () => {
            stopped = true;
            document.removeEventListener("visibilitychange", keepAwake);
            lock?.release();
        };
    }, [soundOn]);

    const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
    const [loadError,     setLoadError]     = useState(false);
    const [activeTab,     setActiveTab]     = useState("tables");
    const [activeOrders,  setActiveOrders]  = useState([]);
    const [allOrders,     setAllOrders]     = useState([]);
    const [menuItems,     setMenuItems]     = useState([]);
    const [loading,       setLoading]       = useState(true);
    const [selectedTable, setSelectedTable] = useState(null);
    const [historyOrder,  setHistoryOrder]  = useState(null);
    const [showAddMenu,   setShowAddMenu]   = useState(false);
    const [editMenuItem,  setEditMenuItem]  = useState(null);
    const [optionGroups,  setOptionGroups]  = useState([]);
    const [showEditGroup, setShowEditGroup] = useState(null);
    const [menuSearchQuery, setMenuSearchQuery] = useState("");
    const [refreshKey,    setRefreshKey]    = useState(0);
    const [refreshing,    setRefreshing]    = useState(false);

    useEffect(() => {
        const unsub = listenToOptionGroups((groups) => setOptionGroups(groups));
        return () => unsub();
    }, [refreshKey]);

    useEffect(() => {
        const unsub = listenToActiveOrders((orders) => {
            const previous = previousIds.current;
            previousIds.current = new Set(orders.map(o => o.id));
            if (previous && audio.current?.state === "running" &&
                orders.some(o => o.status === "pending" && !previous.has(o.id))) {
                playBell(audio.current);
                navigator.vibrate?.([300, 150, 300]);
            }
            setActiveOrders(orders);
            setLoading(false);
            setLoadError(false);
        }, (e) => {
            console.error(e);
            setLoadError(true);
        });
        return () => unsub();
    }, [refreshKey]);

    useEffect(() => {
        const unsub = listenToOrders((orders) => setAllOrders(orders), (e) => {
            console.error(e);
            setLoadError(true);
        });
        return () => unsub();
    }, [refreshKey]);

    useEffect(() => {
        const unsub = listenToMenu((items) => setMenuItems(items));
        return () => unsub();
    }, [refreshKey]);

    const today = new Date().toDateString();
    const todayOrders = allOrders.filter((o) => {
        const d = o.createdAt?.toDate ? o.createdAt.toDate() : new Date(o.createdAt ?? 0);
        return d.toDateString() === today;
    });
    const revenue = todayOrders
        .filter((o) => o.status === "paid" || o.status === "done")
        .reduce((s, o) => s + (o.total ?? 0), 0);
    const unpaidCount = activeOrders.filter((o) => o.status !== "paid").length;

    // Split active orders: dine-in vs takeaway, sorted oldest-first
    const activeTakeawayOrders = [...activeOrders]
        .filter((o) => o.orderType === 'takeaway' || o.table === 'takeaway')
        .sort((a, b) => (a.createdAt?.toDate?.() || new Date(0)) - (b.createdAt?.toDate?.() || new Date(0)));
    const activeDineInOrders = [...activeOrders]
        .filter((o) => o.orderType !== 'takeaway' && o.table !== 'takeaway')
        .sort((a, b) => (a.createdAt?.toDate?.() || new Date(0)) - (b.createdAt?.toDate?.() || new Date(0)));

    function tableOrders(tableNum) {
        return activeOrders.filter((o) => o.table === tableNum);
    }

    function tableStatus(orders) {
        if (orders.length === 0) return "empty";
        if (orders.some((o) => o.status === "pending")) return "pending";
        if (orders.some(o => o.status === "preparing")) return "preparing";
        if (orders.some(o => o.status === "ready")) return "ready";
        return orders.every(o => o.status === "paid") ? "paid" : "pending";
    }

    function tableTotal(orders) {
        return orders.reduce((s, o) => s + (o.total ?? 0), 0);
    }

    function tableSummary(orders) {
        const names = orders.flatMap((o) => (o.items ?? []).map((i) => i.name)).join(", ");
        return names.length > 40 ? names.slice(0, 40) + "…" : names;
    }

    async function handleClearTable(tableNum, finalTotal) {
        const orders = tableOrders(tableNum);
        if (orders.length === 0) return;

        const originalTotal = tableTotal(orders);
        const diff = finalTotal - originalTotal;
        
        if (diff !== 0) {
            const latestOrder = [...orders].sort((a,b)=>(b.createdAt?.toDate?.()||new Date()) - (a.createdAt?.toDate?.()||new Date()))[0];
            await updateOrder(latestOrder.id, { total: (latestOrder.total || 0) + diff });
        }

        await Promise.all(orders.map((o) => updateOrderStatus(o.id, "done")));
        setSelectedTable(null);
    }

    const menuGrouped = useMemo(() => {
        const q = menuSearchQuery.trim().toLowerCase();
        const filtered = q
            ? menuItems.filter(item => item.name?.toLowerCase().includes(q))
            : menuItems;
        const groups = {};
        for (const item of filtered) {
            if (!groups[item.category]) groups[item.category] = [];
            groups[item.category].push(item);
        }
        return groups;
    }, [menuItems, menuSearchQuery]);

    return (
        <div style={{minHeight:'100vh',background:'#FAFAFA',paddingBottom:'80px'}}>
            {/* TOP BAR */}
            <div style={{background:'white',borderBottom:'1px solid #E5E7EB',height:'56px',padding:'0 16px',display:'flex',alignItems:'center',justifyContent:'space-between'}}>
                <div style={{fontWeight:700,fontSize:'17px',color:'#111111',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',marginRight:'8px'}}>แดชบอร์ด ครัวตุ๊กตาอาหารตามสั่ง</div>
                <div style={{display:'flex',alignItems:'center',gap:'10px',flexShrink:0}}>
                    {soundOn && <button onClick={enableSound} style={{padding:6,fontSize:13,borderRadius:8,
                        background:"#D1FAE5",color:"#111827"}}>🔔 ทดสอบเสียง</button>}
                    <button
                        onClick={() => {
                            setRefreshing(true);
                            setRefreshKey(k => k + 1);
                            setTimeout(() => setRefreshing(false), 800);
                        }}
                        title="รีเฟรชข้อมูล"
                        style={{background:'none',border:'1px solid #E5E7EB',borderRadius:'8px',padding:'4px 10px',fontSize:'13px',color:'#6B7280',cursor:'pointer',display:'flex',alignItems:'center',gap:'4px',transition:'all 0.2s'}}
                    >
                        <span style={{display:'inline-block',transition:'transform 0.5s',transform: refreshing ? 'rotate(360deg)' : 'none'}}>🔄</span>
                        <span style={{fontSize:'12px',fontWeight:500}}>รีเฟรช</span>
                    </button>
                    <div style={{display:'flex',alignItems:'center',gap:'6px',fontSize:'13px',fontWeight:600,color: online ? '#047857' : '#DC2626',whiteSpace:'nowrap'}}>
                        <div style={{width:'8px',height:'8px',borderRadius:'4px',background: online ? '#10B981' : '#DC2626'}} />
                        {online ? 'เน็ตปกติ' : 'เน็ตหลุด'}
                    </div>
                </div>
            </div>

            {!soundOn && (
                <button onClick={enableSound} style={{width:'100%',minHeight:'56px',background:'#DC2626',color:'white',border:'none',fontSize:'17px',fontWeight:700}}>
                    🔔 แตะที่นี่เพื่อเปิดเสียงเตือนออเดอร์
                </button>
            )}

            {loadError && (
                <div role="alert" style={{background:'#FEF2F2',color:'#B91C1C',padding:'12px 16px',fontSize:'15px',fontWeight:600}}>
                    โหลดออเดอร์ไม่ได้ กดปุ่มรีเฟรชด้านบน ถ้ายังไม่ได้ ให้ออกจากระบบแล้วเข้าใหม่
                    <button onClick={signOutOwner} style={{display:'block',marginTop:'8px',minHeight:'44px',padding:'8px 16px',fontSize:'15px',fontWeight:600,background:'white',color:'#B91C1C',border:'1px solid #FCA5A5',borderRadius:'8px'}}>ออกจากระบบ</button>
                </div>
            )}

            {/* STATS ROW */}
            <div style={{display:'flex',padding:'12px 16px',background:'#FAFAFA',borderBottom:'1px solid #E5E7EB',gap:'12px'}}>
                <div style={{flex:1,background:'white',padding:'12px',borderRadius:'12px',border:'1px solid #E5E7EB',display:'flex',flexDirection:'column',alignItems:'center'}}>
                    <div style={{fontSize:'11px',color:'#6B7280',marginBottom:'4px'}}>ออเดอร์</div>
                    <div style={{fontSize:'22px',fontWeight:700,color:'#7C3AED'}}>{todayOrders.length}</div>
                </div>
                <div style={{flex:1,background:'white',padding:'12px',borderRadius:'12px',border:'1px solid #E5E7EB',display:'flex',flexDirection:'column',alignItems:'center'}}>
                    <div style={{fontSize:'11px',color:'#6B7280',marginBottom:'4px'}}>รายได้ (฿)</div>
                    <div style={{fontSize:'22px',fontWeight:700,color:'#111111'}}>{revenue}</div>
                </div>
                <div style={{flex:1,background:'white',padding:'12px',borderRadius:'12px',border:'1px solid #E5E7EB',display:'flex',flexDirection:'column',alignItems:'center'}}>
                    <div style={{fontSize:'11px',color:'#6B7280',marginBottom:'4px'}}>รอชำระ</div>
                    <div style={{fontSize:'22px',fontWeight:700,color:'#EF4444'}}>{unpaidCount}</div>
                </div>
            </div>

            {/* TAB BAR */}
            <div style={{display:'flex',background:'white',borderBottom:'1px solid #E5E7EB',overflowX:'auto',scrollbarWidth:'none'}}>
                <button onClick={() => setActiveTab('tables')} style={{flexShrink:0,padding:'12px 14px',background:'none',border:'none',borderBottom: activeTab === 'tables' ? '2px solid #7C3AED' : '2px solid transparent',color: activeTab === 'tables' ? '#7C3AED' : '#6B7280',fontWeight: activeTab === 'tables' ? 600 : 500,fontSize:'14px',whiteSpace:'nowrap'}}>โต๊ะ</button>
                <button onClick={() => setActiveTab('takeaway')} style={{flexShrink:0,padding:'12px 14px',background:'none',border:'none',borderBottom: activeTab === 'takeaway' ? '2px solid #F97316' : '2px solid transparent',color: activeTab === 'takeaway' ? '#F97316' : '#6B7280',fontWeight: activeTab === 'takeaway' ? 600 : 500,fontSize:'14px',whiteSpace:'nowrap',display:'flex',alignItems:'center',gap:'4px'}}>
                    🛍️ สั่งกลับบ้าน
                    {activeTakeawayOrders.filter(o => o.status === 'pending').length > 0 && (
                        <span style={{background:'#F97316',color:'white',borderRadius:'10px',fontSize:'11px',fontWeight:700,padding:'1px 7px',marginLeft:'2px'}}>{activeTakeawayOrders.filter(o => o.status === 'pending').length}</span>
                    )}
                </button>
                <button onClick={() => setActiveTab('history')} style={{flexShrink:0,padding:'12px 14px',background:'none',border:'none',borderBottom: activeTab === 'history' ? '2px solid #7C3AED' : '2px solid transparent',color: activeTab === 'history' ? '#7C3AED' : '#6B7280',fontWeight: activeTab === 'history' ? 600 : 500,fontSize:'14px',whiteSpace:'nowrap'}}>ประวัติ</button>
                <button onClick={() => setActiveTab('menu')} style={{flexShrink:0,padding:'12px 14px',background:'none',border:'none',borderBottom: activeTab === 'menu' ? '2px solid #7C3AED' : '2px solid transparent',color: activeTab === 'menu' ? '#7C3AED' : '#6B7280',fontWeight: activeTab === 'menu' ? 600 : 500,fontSize:'14px',whiteSpace:'nowrap'}}>เมนู</button>
                <button onClick={() => setActiveTab('options')} style={{flexShrink:0,padding:'12px 14px',background:'none',border:'none',borderBottom: activeTab === 'options' ? '2px solid #7C3AED' : '2px solid transparent',color: activeTab === 'options' ? '#7C3AED' : '#6B7280',fontWeight: activeTab === 'options' ? 600 : 500,fontSize:'14px',whiteSpace:'nowrap'}}>กลุ่มตัวเลือก</button>
                <button onClick={() => setActiveTab('analytics')} style={{flexShrink:0,padding:'12px 14px',background:'none',border:'none',borderBottom: activeTab === 'analytics' ? '2px solid #7C3AED' : '2px solid transparent',color: activeTab === 'analytics' ? '#7C3AED' : '#6B7280',fontWeight: activeTab === 'analytics' ? 600 : 500,fontSize:'14px',whiteSpace:'nowrap'}}>📊 สรุปยอดขาย</button>
            </div>

            <div style={{padding:'16px'}}>
                {activeTab === 'tables' && (
                    <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:'10px'}}>
                        {loading ? <div style={{gridColumn:'1 / -1',textAlign:'center',padding:'32px',color:'#6B7280'}}>กำลังโหลด...</div> : (
                            Array.from({ length: NUM_TABLES }, (_, i) => i + 1).map((tableNum) => {
                                const orders = tableOrders(tableNum);
                                const status = tableStatus(orders);
                                const total  = tableTotal(orders);

                                return (
                                    <button
                                        key={tableNum}
                                        onClick={() => status !== "empty" && setSelectedTable(tableNum)}
                                        disabled={status === "empty"}
                                        style={{
                                            background:'white',
                                            border:'1px solid #E5E7EB',
                                            borderRadius:'12px',
                                            padding:'12px',
                                            display:'flex',
                                            flexDirection:'column',
                                            textAlign:'left',
                                            borderLeft: status === 'pending' ? '3px solid #F59E0B' : status === 'preparing' ? '3px solid #EA580C' : status === 'empty' ? '1px solid #E5E7EB' : '3px solid #10B981',
                                            opacity: status === 'empty' ? 0.6 : 1
                                        }}
                                    >
                                        <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',width:'100%',marginBottom:'12px'}}>
                                            <div style={{fontSize:'15px',fontWeight:700,color:'#111111'}}>โต๊ะ {tableNum}</div>
                                            <StatusBadge status={status} />
                                        </div>
                                        {status !== 'empty' && (
                                            <>
                                                <div style={{fontSize:'12px',color:'#6B7280',whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis',width:'100%'}}>{tableSummary(orders)}</div>
                                                <div style={{fontSize:'14px',fontWeight:700,color:'#7C3AED',marginTop:'6px'}}>฿{total.toLocaleString()}</div>
                                            </>
                                        )}
                                    </button>
                                );
                            })
                        )}
                    </div>
                )}

                {activeTab === 'takeaway' && (
                    <div>
                        {activeTakeawayOrders.length === 0 ? (
                            <div style={{textAlign:'center',padding:'48px 24px',color:'#6B7280'}}>
                                <div style={{fontSize:'40px',marginBottom:'12px'}}>🛍️</div>
                                <div style={{fontSize:'15px',fontWeight:600,marginBottom:'4px'}}>ยังไม่มีออเดอร์สั่งกลับบ้าน</div>
                            </div>
                        ) : (
                            activeTakeawayOrders.map((order) => (
                                <div
                                    key={order.id}
                                    style={{
                                        background:'linear-gradient(135deg,#FFF7ED,#FFFBF5)',
                                        border:'2px solid',
                                        borderColor: order.status === 'pending' ? '#F97316' : order.status === 'ready' ? '#10B981' : '#FED7AA',
                                        borderRadius:'14px',
                                        padding:'14px 16px',
                                        marginBottom:'10px',
                                    }}
                                >
                                    <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',marginBottom:'8px'}}>
                                        <div>
                                            <div style={{fontSize:'16px',fontWeight:800,color:'#EA580C'}}>🛍️ คิวที่ {order.queueNumber ?? '-'}</div>
                                            <div style={{fontSize:'13px',fontWeight:600,color:'#374151',marginTop:'2px'}}>คุณ: {order.customerName || '-'}</div>
                                        </div>
                                        <StatusBadge status={order.status} />
                                    </div>
                                    <div style={{fontSize:14,overflowWrap:"anywhere",marginBottom:12}}>
                                        {(order.items ?? []).map((item,i) => (
                                            <div key={i} style={{paddingBlock:6}}>
                                                <strong>{item.name} ×{item.qty} · ฿{item.price * item.qty}</strong>
                                                <div>{item.selectedOptions?.map(o => o.choiceLabel || o.name).join(" · ")}</div>
                                                <OrderNote>{item.specialNote}</OrderNote>
                                            </div>
                                        ))}
                                        <OrderNote>{order.note}</OrderNote>
                                    </div>
                                    <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
                                        <div style={{fontSize:'14px',fontWeight:700,color:'#7C3AED'}}>฿{(order.total ?? 0).toLocaleString()}</div>
                                        <div style={{display:'flex',gap:'6px'}}>
                                            {order.status === 'pending' && (
                                                <button onClick={() => changeStatus(order.id,'preparing')} style={{fontSize:'15px',minHeight:'44px',padding:'8px 16px',background:'#FFF7ED',color:'#EA580C',border:'1px solid #FDBA74',borderRadius:'8px',fontWeight:600,cursor:'pointer'}}>กำลังทำ</button>
                                            )}
                                            {order.status === 'preparing' && (
                                                <button onClick={() => changeStatus(order.id,'ready')} style={{fontSize:'15px',minHeight:'44px',padding:'8px 16px',background:'#D1FAE5',color:'#059669',border:'1px solid #6EE7B7',borderRadius:'8px',fontWeight:600,cursor:'pointer'}}>พร้อมแล้ว</button>
                                            )}
                                        </div>
                                    </div>
                                    <TakeawayPayment key={order.id + ":" + order.total} order={order} />
                                </div>
                            ))
                        )}
                    </div>
                )}

                {activeTab === 'history' && (
                    <div>
                        {allOrders.length === 0 ? <div style={{textAlign:'center',padding:'32px',color:'#6B7280'}}>ไม่มีประวัติออเดอร์</div> : (
                            [...allOrders].sort((a,b) => (b.createdAt?.toDate?.() || new Date()) - (a.createdAt?.toDate?.() || new Date())).map(order => (
                                <button key={order.id} onClick={() => setHistoryOrder(order)} style={{width:'100%',textAlign:'left',background: order.orderType === 'takeaway' ? '#FFF7ED' : 'white',border:'1px solid',borderColor: order.orderType === 'takeaway' ? '#FED7AA' : '#E5E7EB',borderRadius:'10px',padding:'12px',marginBottom:'8px',display:'flex',flexDirection:'column'}}>
                                    <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',width:'100%',marginBottom:'8px'}}>
                                        <div style={{display:'flex',alignItems:'center',gap:'8px'}}>
                                            {order.orderType === 'takeaway'
                                                ? <div style={{fontSize:'14px',fontWeight:700,color:'#EA580C'}}>🛍️ คิว {order.queueNumber ?? '-'} · {order.customerName}</div>
                                                : <div style={{fontSize:'14px',fontWeight:700,color:'#111111'}}>โต๊ะ {order.table}</div>
                                            }
                                            <div style={{fontSize:'12px',color:'#6B7280'}}>{formatTime(order.createdAt)}</div>
                                        </div>
                                        <StatusBadge status={order.status} />
                                    </div>
                                    <div style={{fontSize:'13px',color:'#6B7280',whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis',width:'100%',marginBottom:'6px'}}>
                                        {(order.items ?? []).map((i) => `${i.name} ×${i.qty}`).join(", ")}
                                    </div>
                                    <div style={{fontSize:'15px',fontWeight:700,color:'#111111'}}>฿{(order.total ?? 0).toLocaleString()}</div>
                                </button>
                            ))
                        )}
                    </div>
                )}

                {activeTab === 'menu' && (
                    <div>
                        {/* Menu Search Input */}
                        <div style={{position:'relative',marginBottom:'16px'}}>
                            <span style={{position:'absolute',left:'12px',top:'50%',transform:'translateY(-50%)',fontSize:'16px',pointerEvents:'none',lineHeight:1}}>🔍</span>
                            <input
                                type="text"
                                value={menuSearchQuery}
                                onChange={e => setMenuSearchQuery(e.target.value)}
                                placeholder="ค้นหาชื่อเมนู..."
                                style={{
                                    width:'100%',
                                    boxSizing:'border-box',
                                    padding:'10px 12px 10px 38px',
                                    border:'1px solid #E5E7EB',
                                    borderRadius:'12px',
                                    fontSize:'15px',
                                    outline:'none',
                                    background:'white',
                                    boxShadow:'0 1px 3px rgba(0,0,0,0.05)',
                                    color:'#111111',
                                }}
                            />
                            {menuSearchQuery && (
                                <button
                                    onClick={() => setMenuSearchQuery('')}
                                    style={{position:'absolute',right:'10px',top:'50%',transform:'translateY(-50%)',background:'none',border:'none',fontSize:'16px',color:'#9CA3AF',cursor:'pointer',lineHeight:1}}
                                >
                                    ✕
                                </button>
                            )}
                        </div>

                        {/* Menu results count when searching */}
                        {menuSearchQuery.trim() && (
                            <div style={{fontSize:'12px',color:'#6B7280',marginBottom:'12px',paddingLeft:'2px'}}>
                                พบ {Object.values(menuGrouped).flat().length} รายการ
                            </div>
                        )}

                        {Object.entries(menuGrouped).length === 0 && menuSearchQuery.trim() && (
                            <div style={{textAlign:'center',padding:'40px 16px',color:'#9CA3AF'}}>
                                <div style={{fontSize:'32px',marginBottom:'8px'}}>🔍</div>
                                <div style={{fontSize:'14px'}}>ไม่พบเมนู &quot;{menuSearchQuery}&quot;</div>
                            </div>
                        )}
                        {Object.entries(menuGrouped).map(([cat, items]) => (
                            <div key={cat} style={{marginBottom:'24px'}}>
                                <div style={{fontSize:'12px',fontWeight:600,color:'#7C3AED',textTransform:'uppercase',letterSpacing:'0.5px',marginBottom:'12px'}}>{CATEGORIES[cat] ?? cat}</div>
                                {items.map(item => (
                                    <div key={item.id} style={{display:'flex',padding:'14px 16px',background:'white',border:'1px solid #E5E7EB',borderRadius:'12px',marginBottom:'8px',alignItems:'center'}}>
                                        <div style={{width:'48px',height:'48px',borderRadius:'8px',overflow:'hidden',background:'#F3F4F6',display:'flex',alignItems:'center',justifyContent:'center',marginRight:'12px',flexShrink:0}}>
                                            {item.imageUrl ? <img src={item.imageUrl} alt={item.name} style={{width:'100%',height:'100%',objectFit:'cover'}} /> : <div style={{fontSize:'24px'}}>{item.emoji}</div>}
                                        </div>
                                        <div style={{flex:1,minWidth:0}}>
                                            <div style={{fontSize:'15px',fontWeight:500,color:'#111111',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',display:'flex',alignItems:'center',gap:'6px'}}>
                                                {item.name}
                                                {item.isRecommended && (
                                                    <span style={{fontSize:'10px',fontWeight:700,color:'white',background:'linear-gradient(135deg,#F97316,#EF4444)',padding:'1px 6px',borderRadius:'10px',flexShrink:0}}>⭐ แนะนำ</span>
                                                )}
                                            </div>
                                            <div style={{fontSize:'14px',fontWeight:700,color:'#7C3AED'}}>฿{item.price}</div>
                                        </div>
                                        <div style={{display:'flex',alignItems:'center',gap:'8px',flexShrink:0}}>
                                            <button
                                                onClick={() => setEditMenuItem(item)}
                                                style={{padding:'6px 12px',fontSize:'12px',fontWeight:600,background:'#F3F4F6',color:'#374151',border:'1px solid #E5E7EB',borderRadius:'8px',cursor:'pointer'}}
                                            >✏️ แก้ไข</button>
                                            <button 
                                                onClick={() => updateMenuAvailability(item.id, !item.available)}
                                                style={{width:'44px',height:'24px',borderRadius:'12px',background: item.available ? '#7C3AED' : '#D1D5DB',border:'none',position:'relative',transition:'background 0.2s',cursor:'pointer'}}
                                            >
                                                <div style={{width:'20px',height:'20px',borderRadius:'10px',background:'white',position:'absolute',top:'2px',left: item.available ? '22px' : '2px',transition:'left 0.2s',boxShadow:'0 1px 3px rgba(0,0,0,0.1)'}} />
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ))}

                        <button onClick={() => setShowAddMenu(true)} style={{position:'fixed',bottom:'24px',right:'24px',width:'56px',height:'56px',borderRadius:'28px',background:'#7C3AED',color:'white',border:'none',fontSize:'28px',display:'flex',alignItems:'center',justifyContent:'center',boxShadow:'0 4px 12px rgba(124,58,237,0.3)',zIndex:30}}>
                            +
                        </button>
                    </div>
                )}

                {activeTab === 'options' && (
                    <div>
                        {optionGroups.length === 0 ? <div style={{textAlign:'center',padding:'32px',color:'#6B7280'}}>ไม่มีกลุ่มตัวเลือก</div> : (
                            optionGroups.map(group => (
                                <button key={group.id} onClick={() => setShowEditGroup(group)} style={{width:'100%',textAlign:'left',background:'white',border:'1px solid #E5E7EB',borderRadius:'12px',padding:'16px',marginBottom:'8px',display:'flex',justifyContent:'space-between',alignItems:'center'}}>
                                    <div>
                                        <div style={{fontSize:'15px',fontWeight:600,color:'#111111',marginBottom:'4px'}}>{group.name}</div>
                                        <div style={{fontSize:'13px',color:'#6B7280'}}>{group.options.map(o => `${o.name} (+฿${o.price})`).join(", ")}</div>
                                    </div>
                                    <div style={{color:'#7C3AED',fontSize:'18px'}}>›</div>
                                </button>
                            ))
                        )}
                        <button onClick={() => setShowEditGroup("new")} style={{position:'fixed',bottom:'24px',right:'24px',width:'56px',height:'56px',borderRadius:'28px',background:'#7C3AED',color:'white',border:'none',fontSize:'28px',display:'flex',alignItems:'center',justifyContent:'center',boxShadow:'0 4px 12px rgba(124,58,237,0.3)',zIndex:30}}>
                            +
                        </button>
                    </div>
                )}

                {activeTab === 'analytics' && (() => {
                    const doneOrders = todayOrders.filter((o) => o.status === 'paid' || o.status === 'done');
                    const todayRevenue = doneOrders.reduce((s, o) => s + (o.total ?? 0), 0);

                    // Count items sold
                    const itemCount = {};
                    doneOrders.forEach((o) => {
                        (o.items ?? []).forEach((item) => {
                            const key = item.name;
                            itemCount[key] = (itemCount[key] ?? 0) + (item.qty ?? 1);
                        });
                    });
                    const topItems = Object.entries(itemCount)
                        .sort((a, b) => b[1] - a[1])
                        .slice(0, 5);

                    const rankColors = ['#F59E0B','#9CA3AF','#CD7F32','#7C3AED','#7C3AED'];
                    const rankEmojis = ['🥇','🥈','🥉','4️⃣','5️⃣'];

                    return (
                        <div style={{display:'flex',flexDirection:'column',gap:'16px'}}>

                            {/* Revenue card */}
                            <div style={{background:'linear-gradient(135deg,#7C3AED,#9D5CF6)',borderRadius:'16px',padding:'24px',color:'white',boxShadow:'0 4px 16px rgba(124,58,237,0.3)'}}>
                                <div style={{fontSize:'13px',fontWeight:600,opacity:0.85,marginBottom:'8px',letterSpacing:'0.3px'}}>💰 ยอดขายรวมวันนี้</div>
                                <div style={{fontSize:'40px',fontWeight:800,letterSpacing:'-1px',lineHeight:1}}>฿{todayRevenue.toLocaleString()}</div>
                                <div style={{fontSize:'12px',opacity:0.7,marginTop:'8px'}}>จากออเดอร์ที่ปิดแล้ว {doneOrders.length} บิล</div>
                            </div>

                            {/* Order count + all-order count row */}
                            <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:'12px'}}>
                                <div style={{background:'white',borderRadius:'14px',padding:'18px',border:'1px solid #E5E7EB',boxShadow:'0 1px 4px rgba(0,0,0,0.04)'}}>
                                    <div style={{fontSize:'11px',color:'#6B7280',fontWeight:600,marginBottom:'6px',letterSpacing:'0.3px'}}>🧾 ออเดอร์วันนี้</div>
                                    <div style={{fontSize:'32px',fontWeight:800,color:'#7C3AED',lineHeight:1}}>{todayOrders.length}</div>
                                    <div style={{fontSize:'12px',color:'#9CA3AF',marginTop:'4px'}}>บิล</div>
                                </div>
                                <div style={{background:'white',borderRadius:'14px',padding:'18px',border:'1px solid #E5E7EB',boxShadow:'0 1px 4px rgba(0,0,0,0.04)'}}>
                                    <div style={{fontSize:'11px',color:'#6B7280',fontWeight:600,marginBottom:'6px',letterSpacing:'0.3px'}}>✅ ปิดโต๊ะแล้ว</div>
                                    <div style={{fontSize:'32px',fontWeight:800,color:'#10B981',lineHeight:1}}>{doneOrders.length}</div>
                                    <div style={{fontSize:'12px',color:'#9CA3AF',marginTop:'4px'}}>บิล</div>
                                </div>
                            </div>

                            {/* Top 5 best sellers */}
                            <div style={{background:'white',borderRadius:'14px',border:'1px solid #E5E7EB',overflow:'hidden',boxShadow:'0 1px 4px rgba(0,0,0,0.04)'}}>
                                <div style={{padding:'16px 16px 12px',borderBottom:'1px solid #F3F4F6',display:'flex',alignItems:'center',gap:'8px'}}>
                                    <span style={{fontSize:'16px'}}>🏆</span>
                                    <span style={{fontSize:'14px',fontWeight:700,color:'#111111'}}>5 อันดับเมนูขายดีวันนี้</span>
                                </div>
                                {topItems.length === 0 ? (
                                    <div style={{padding:'32px',textAlign:'center',color:'#9CA3AF',fontSize:'14px'}}>ยังไม่มีข้อมูลการขาย</div>
                                ) : (
                                    topItems.map(([name, count], i) => (
                                        <div key={name} style={{display:'flex',alignItems:'center',padding:'12px 16px',borderBottom: i < topItems.length - 1 ? '1px solid #F9FAFB' : 'none'}}>
                                            <div style={{width:'32px',textAlign:'center',fontSize:'18px',marginRight:'12px',flexShrink:0}}>{rankEmojis[i]}</div>
                                            <div style={{flex:1,fontSize:'14px',fontWeight:500,color:'#111111',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',paddingRight:'8px'}}>{name}</div>
                                            <div style={{flexShrink:0,display:'flex',alignItems:'center',gap:'6px'}}>
                                                <div style={{height:'6px',width:`${Math.max(24, (count / (topItems[0]?.[1] || 1)) * 80)}px`,background:rankColors[i],borderRadius:'3px',opacity:0.7}} />
                                                <span style={{fontSize:'14px',fontWeight:700,color:rankColors[i],minWidth:'32px',textAlign:'right'}}>{count} จาน</span>
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>

                            {/* Average per bill */}
                            {doneOrders.length > 0 && (
                                <div style={{background:'#F0FDF4',borderRadius:'14px',padding:'16px',border:'1px solid #BBF7D0',display:'flex',justifyContent:'space-between',alignItems:'center'}}>
                                    <div>
                                        <div style={{fontSize:'12px',color:'#16A34A',fontWeight:600,marginBottom:'4px'}}>📈 เฉลี่ยต่อบิล</div>
                                        <div style={{fontSize:'12px',color:'#6B7280'}}>ยอดก่อนปิดโต๊ะ</div>
                                    </div>
                                    <div style={{fontSize:'26px',fontWeight:800,color:'#16A34A'}}>฿{Math.round(todayRevenue / doneOrders.length).toLocaleString()}</div>
                                </div>
                            )}

                            <button onClick={() => window.confirm('ออกจากระบบ? ครั้งหน้าต้องใส่อีเมลและรหัสผ่านใหม่') && signOutOwner()} style={{minHeight:'44px',background:'none',border:'none',fontSize:'14px',color:'#6B7280',textDecoration:'underline'}}>ออกจากระบบ</button>
                        </div>
                    );
                })()}
            </div>

            {selectedTable !== null && <TableModal tableNum={selectedTable} orders={tableOrders(selectedTable)} onClose={() => setSelectedTable(null)} onClear={(total) => handleClearTable(selectedTable, total)} />}
            {historyOrder && <HistoryModal order={historyOrder} onClose={() => setHistoryOrder(null)} />}
            {showAddMenu && <AddMenuModal optionGroups={optionGroups} onClose={() => setShowAddMenu(false)} />}
            {editMenuItem && <MenuItemFormModal optionGroups={optionGroups} editItem={editMenuItem} onClose={() => setEditMenuItem(null)} />}
            {showEditGroup && <OptionGroupModal group={showEditGroup === "new" ? null : showEditGroup} onClose={() => setShowEditGroup(null)} />}
        </div>
    );
}
