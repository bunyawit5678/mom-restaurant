"use client";

import { useEffect, useState } from "react";
import { listenToUser, signInOwner } from "@/lib/auth";

const inputStyle = {width:'100%',borderRadius:'12px',padding:'14px',border:'1px solid #D1D5DB',fontSize:'17px',outline:'none',background:'white'};

function loginError(code) {
    if (code === "auth/network-request-failed") return "ต่อเน็ตไม่ได้ ลองใหม่อีกครั้ง";
    if (code === "auth/too-many-requests") return "ลองผิดหลายครั้งเกินไป รอสักครู่แล้วลองใหม่";
    if (["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-email"].includes(code)) return "อีเมลหรือรหัสผ่านไม่ถูกต้อง";
    return "เข้าสู่ระบบไม่ได้ ลองใหม่อีกครั้ง";
}

/** Shows the login form until the owner is signed in. The data itself is protected by firestore.rules. */
export default function OwnerGate({ children }) {
    const [user, setUser] = useState(undefined); // undefined = still checking
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => listenToUser(setUser), []);

    async function handleSubmit(e) {
        e.preventDefault();
        setSaving(true);
        setError("");
        try {
            await signInOwner(email.trim(), password);
        } catch (err) {
            console.error(err);
            setError(loginError(err.code));
        } finally {
            setSaving(false);
        }
    }

    if (user === undefined) return <div style={{textAlign:'center',padding:'48px 24px',color:'#6B7280'}}>กำลังโหลด...</div>;
    if (user) return children;

    return (
        <div style={{minHeight:'100vh',background:'#FAFAFA',padding:'48px 24px'}}>
            <h1 style={{fontSize:'24px',fontWeight:700,marginBottom:'4px'}}>เข้าหน้าร้าน</h1>
            <p style={{fontSize:'15px',color:'#4B5563',marginBottom:'24px'}}>ใส่ครั้งเดียว เครื่องนี้จะจำไว้ให้</p>
            <form onSubmit={handleSubmit} style={{display:'flex',flexDirection:'column',gap:'16px'}}>
                <label style={{fontSize:'15px',fontWeight:600}}>อีเมล
                    <input type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} style={{...inputStyle,marginTop:'6px'}} />
                </label>
                <label style={{fontSize:'15px',fontWeight:600}}>รหัสผ่าน
                    <input type={showPassword ? "text" : "password"} autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} style={{...inputStyle,marginTop:'6px'}} />
                </label>
                <label style={{fontSize:'15px',display:'flex',alignItems:'center',gap:'10px',minHeight:'44px'}}>
                    <input type="checkbox" checked={showPassword} onChange={e => setShowPassword(e.target.checked)} style={{width:'20px',height:'20px',accentColor:'#7C3AED'}} />
                    แสดงรหัสผ่าน
                </label>
                {error && <div role="alert" style={{fontSize:'15px',fontWeight:600,color:'#B91C1C',background:'#FEF2F2',borderRadius:'12px',padding:'12px'}}>{error}</div>}
                <button type="submit" disabled={saving} style={{minHeight:'52px',background:'#7C3AED',color:'white',border:'none',borderRadius:'12px',fontSize:'17px',fontWeight:700,opacity: saving ? 0.6 : 1}}>{saving ? "กำลังเข้า..." : "เข้าสู่ระบบ"}</button>
            </form>
        </div>
    );
}
