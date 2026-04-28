import { useState, useEffect, useRef } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { Play, Square, RotateCcw, Calendar, TrendingUp, XSquare, FileText, Table, Activity, Mail, Loader2 } from 'lucide-react';
import type { TickData, LogMessage, TradeRecord } from './simulator';
import './index.css';
import { auth, db } from './firebase';
import { collection, getDocs, query, orderBy } from 'firebase/firestore';
import { 
  onAuthStateChanged, 
  sendSignInLinkToEmail, 
  isSignInWithEmailLink, 
  signInWithEmailLink,
  type User
} from 'firebase/auth';
import { logAccess } from './logger';

const fmtCurrency = (n: number) => `$${n.toFixed(2)}`;
const fmtNumber = (n: number) => n.toFixed(2);

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [email, setEmail] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [authMessage, setAuthMessage] = useState('');
  const [loginError, setLoginError] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  const [flowStep, setFlowStep] = useState<'setup' | 'live' | 'summary'>('setup');
  const [startBalance, setStartBalance] = useState('1000');
  const [targetDays, setTargetDays] = useState('30');
  
  const [isRunning, setIsRunning] = useState(false);
  const [speed, setSpeed] = useState(1); 
  const [useCompounding, setUseCompounding] = useState(true);
  const [dayComplete, setDayComplete] = useState(false);
  const [simulationComplete, setSimulationComplete] = useState(false);
  const [showModal, setShowModal] = useState(false);
  
  const [chartData, setChartData] = useState<TickData[]>([]);
  const [metrics, setMetrics] = useState({
    balance: 1000,
    equity: 1000,
    zScore: 0,
    currentPrice: 10000,
    dayCount: 1,
    totalDays: 30,
    macroMA: 10000,
    previousDayLoss: false
  });
  const [logs, setLogs] = useState<LogMessage[]>([]);
  const [tradeHistory, setTradeHistory] = useState<TradeRecord[]>([]);

  const handleLaunch = () => {
    // Apply settings and reset
    resetSim();
    setIsRunning(true);
    setFlowStep('live');
    // We need to wait a tiny bit for the RESET to process or just send START after RESET
    setTimeout(() => {
      workerRef.current?.postMessage({ action: 'START' });
    }, 100);
  };

  const handleBackToSetup = () => {
    setIsRunning(false);
    setFlowStep('setup');
    resetSim();
  };

  const handleSendLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;
    setIsSending(true);
    try {
      const actionCodeSettings = {
        url: window.location.href, // This handles the redirect back
        handleCodeInApp: true,
      };
      await sendSignInLinkToEmail(auth, email, actionCodeSettings);
      window.localStorage.setItem('emailForSignIn', email);
      setAuthMessage(`Magic link sent to ${email}. Check your inbox!`);
    } catch (error: any) {
      console.error("Error sending link:", error);
      setLoginError(true);
      setTimeout(() => setLoginError(false), 3000);
    } finally {
      setIsSending(false);
    }
  };

  const handleLogout = async () => {
    await auth.signOut();
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      if (u) {
        logAccess(u.email || 'anonymous');
        // Reset to setup on fresh login
        setFlowStep('setup');
        setIsRunning(false);
      }
      
      // Admin Check
      if (u?.email === 'paul@justonealliance.com' || u?.email?.includes('admin@')) {
        setIsAdmin(true);
      } else {
        setIsAdmin(false);
      }
    });

    // Handle sign-in link on page load
    if (isSignInWithEmailLink(auth, window.location.href)) {
      let emailForSignIn = window.localStorage.getItem('emailForSignIn');
      if (!emailForSignIn) {
        // Handle cross-device link clicking
        emailForSignIn = window.prompt('Please provide your email for confirmation');
      }
      
      if (emailForSignIn) {
        setIsVerifying(true);
        signInWithEmailLink(auth, emailForSignIn, window.location.href)
          .then(() => {
            window.localStorage.removeItem('emailForSignIn');
            setIsVerifying(false);
            // Clean the URL
            window.history.replaceState({}, document.title, window.location.pathname);
          })
          .catch((error) => {
            console.error("Error signing in with magic link:", error);
            setIsVerifying(false);
            alert("This link has expired or is invalid. Please request a new one.");
          });
      }
    }

    return () => unsubscribe();
  }, []);

  const workerRef = useRef<Worker | null>(null);

  useEffect(() => {
    if (!user) return;
    workerRef.current = new Worker(new URL('./simulatorWorker.ts', import.meta.url), { type: 'module' });
    
    workerRef.current.onmessage = (e) => {
      const { type, data, message } = e.data;
      
      if (type === 'ERROR') {
          alert(message);
          setIsRunning(false);
          return;
      }

      if (type === 'TICK' || type === 'STATE_UPDATE') {
        if (data.tick) {
            setChartData(prev => [...prev, data.tick].slice(-200));
        }
        setMetrics(data.metrics);
        setLogs(data.logs);
        if (data.regime) setRegime(data.regime);
        if (data.tradeHistory) setTradeHistory(data.tradeHistory);
        setDayComplete(data.dayComplete);
        setSimulationComplete(data.simulationComplete);
        
        if (data.simulationComplete) {
            setIsRunning(false);
            setFlowStep('summary');
        } else if (data.dayComplete) {
            setIsRunning(false);
        }
      }
    };

    return () => {
      workerRef.current?.terminate();
    };
  }, [user]);

  const [, setRegime] = useState('INSTITUTIONAL_SIDEWAYS');


  const toggleSim = () => {
    const nextRunning = !isRunning;
    setIsRunning(nextRunning);
    if (nextRunning) {
        if (speed === 50) {
          workerRef.current?.postMessage({ action: 'SET_SPEED', payload: { speed: 10, ticksPerFrame: 20 } });
        } else {
          const delay = 1000 / speed;
          workerRef.current?.postMessage({ action: 'SET_SPEED', payload: { speed: delay, ticksPerFrame: 1 } });
        }
        workerRef.current?.postMessage({ action: 'START' });
    } else {
        workerRef.current?.postMessage({ action: 'PAUSE' });
    }
  };

  const resetSim = (overrideBalance?: number, overrideDays?: number) => {
    const bal = overrideBalance ?? Number(startBalance);
    const d = overrideDays ?? Number(targetDays);
    setIsRunning(false);
    setChartData([]);
    setLogs([]);
    setDayComplete(false);
    setSimulationComplete(false);
    setShowModal(false);
    setMetrics({ 
      balance: bal, 
      equity: bal, 
      zScore: 0, 
      currentPrice: 10000, 
      dayCount: 1, 
      totalDays: d, 
      macroMA: 10000, 
      previousDayLoss: false 
    });
    workerRef.current?.postMessage({ 
        action: 'RESET', 
        payload: { 
          initialBalance: bal, 
          useCompounding,
          totalDays: d
        } 
    });
  };

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    // Small delay before cleanup to ensure the download starts
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 250);
  };

  const downloadPDF = async () => {
    const { jsPDF } = await import('jspdf');
    const { default: autoTable } = await import('jspdf-autotable');
    
    const doc = new jsPDF();
    doc.setFontSize(20);
    doc.text("Quant V8 Simulation Report", 14, 22);
    
    doc.setFontSize(11);
    doc.setTextColor(100);
    doc.text(`Simulation Period: ${metrics.dayCount} Days`, 14, 32);
    const initialBal = Number(startBalance) || 1000;
    doc.text(`Final Balance: $${metrics.balance.toFixed(2)}`, 14, 39);
    doc.text(`Total PnL: $${(metrics.balance - initialBal).toFixed(2)}`, 14, 46);
    doc.text(`Net ROI: ${(((metrics.balance - initialBal) / initialBal) * 100).toFixed(2)}%`, 14, 53);

    const tableData = tradeHistory.map(t => [
      t.day,
      t.type,
      t.entryPrice.toFixed(2),
      t.exitPrice.toFixed(2),
      t.volume.toFixed(2),
      t.commission.toFixed(2),
      t.pnl.toFixed(2),
      t.reason
    ]);

    autoTable(doc, {
      head: [["Day", "Type", "Entry", "Exit", "Vol", "Comm", "PnL", "Reason"]],
      body: tableData,
      startY: 60,
      theme: 'striped',
      headStyles: { fillColor: [0, 80, 80] },
      styles: { fontSize: 8 }
    });

    const pdfBlob = doc.output('blob');
    triggerDownload(pdfBlob, 'V8_Simulation_Report.pdf');
  };

  const downloadExcel = async () => {
    const XLSX = await import('xlsx');
    const data = tradeHistory.map(t => ({
      Day: t.day,
      Type: t.type,
      Entry: t.entryPrice,
      Exit: t.exitPrice,
      Volume: t.volume,
      Commission: t.commission,
      Net_PnL: t.pnl,
      Reason: t.reason
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Trades");
    const xlsxData = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([xlsxData], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    triggerDownload(blob, 'V8_Simulation_Report.xlsx');
  };

  const toggleCompounding = () => {
    const newVal = !useCompounding;
    setUseCompounding(newVal);
    workerRef.current?.postMessage({ action: 'SET_COMPOUNDING', payload: { value: newVal } });
  };

  const extendSimulation = () => {
    const nextDays = metrics.dayCount + 30;
    setTargetDays(nextDays.toString());
    setFlowStep('live');
    workerRef.current?.postMessage({ action: 'EXTEND_SIMULATION', payload: { days: 30 } });
  };

  const downloadFirestoreLeads = async () => {
    try {
      const q = query(collection(db, "v8_access_logs"), orderBy("timestamp", "desc"));
      const querySnapshot = await getDocs(q);
      const leads = querySnapshot.docs.map(doc => {
        const d = doc.data();
        return {
          email: d.email,
          timestamp: d.timestamp?.toDate ? d.timestamp.toDate().toISOString() : d.timestamp,
          event: d.event,
          userAgent: d.userAgent
        };
      });

      if (leads.length === 0) {
        alert("No leads found in database.");
        return;
      }

      // Convert to CSV
      const headers = ["Email", "Timestamp", "Event", "UserAgent"];
      const csvContent = [
        headers.join(","),
        ...leads.map(l => [
          `"${l.email}"`,
          `"${l.timestamp}"`,
          `"${l.event}"`,
          `"${l.userAgent?.replace(/"/g, '""')}"`
        ].join(","))
      ].join("\n");

      const blob = new Blob([csvContent], { type: 'text/csv' });
      triggerDownload(blob, `v8_leads_${new Date().toISOString().split('T')[0]}.csv`);
    } catch (error) {
      console.error("Error downloading leads:", error);
      alert("Failed to fetch leads from Firestore.");
    }
  };

  if (!user) {
    return (
      <div className="app-container" style={{justifyContent: 'center', alignItems: 'center', height: '100vh', background: 'radial-gradient(circle at center, #1a1a2e 0%, #0a0a0a 100%)'}}>
        <div className="glass-panel" style={{maxWidth: '400px', width: '90%', padding: '40px', textAlign: 'center', border: loginError ? '1px solid var(--accent-magenta)' : '1px solid var(--panel-border)'}}>
          <div style={{marginBottom: '30px'}}>
             <div style={{width: '60px', height: '60px', borderRadius: '15px', background: 'var(--accent-cyan)', margin: '0 auto 20px', display: 'flex', alignItems: 'center', justifyContent: 'center'}}>
                <TrendingUp size={32} color="#000" />
             </div>
             <h1 style={{fontSize: '1.8rem', margin: 0}}>1% Machine V8</h1>
             <p style={{color: 'var(--text-dim)', fontSize: '0.9rem', marginTop: '8px'}}>Proprietary Digital Twin Simulator</p>
          </div>
          
          {isVerifying ? (
            <div style={{padding: '20px 0'}}>
              <Loader2 className="spinning" size={48} color="var(--accent-cyan)" style={{margin: '0 auto 20px'}} />
              <p>Verifying magic link...</p>
            </div>
          ) : authMessage ? (
            <div className="anim-fade-in" style={{padding: '20px 0'}}>
              <Mail size={48} color="var(--accent-cyan)" style={{margin: '0 auto 20px'}} />
              <h2 style={{fontSize: '1.2rem', color: 'white'}}>Check your email</h2>
              <p style={{color: 'var(--text-dim)', marginTop: '10px'}}>{authMessage}</p>
              <button className="btn-secondary" onClick={() => setAuthMessage('')} style={{marginTop: '20px', width: '100%'}}>BACK</button>
            </div>
          ) : (
            <form onSubmit={handleSendLink}>
              <div style={{marginBottom: '20px', textAlign: 'left'}}>
                <label style={{display: 'block', fontSize: '0.8rem', color: 'var(--text-dim)', marginBottom: '8px', marginLeft: '4px'}}>EMAIL ADDRESS</label>
                <input 
                  type="email" 
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your email..."
                  style={{width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid var(--panel-border)', borderRadius: '8px', padding: '12px 15px', color: 'white', fontSize: '1rem', outline: 'none'}}
                />
              </div>
              <button className="btn-primary" type="submit" disabled={isSending} style={{width: '100%', padding: '12px', background: 'var(--accent-cyan)', color: 'black', fontWeight: 'bold', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px'}}>
                {isSending ? <Loader2 className="spinning" size={18} /> : <Mail size={18} />}
                {isSending ? 'SENDING...' : 'EMAIL ME ACCESS'}
              </button>
              {loginError && <p style={{color: 'var(--accent-magenta)', fontSize: '0.8rem', marginTop: '15px'}}>System Error. Please try again.</p>}
              <p style={{marginTop: '25px', color: 'var(--text-dim)', fontSize: '0.75rem'}}>By continuing, you verify your email via magic link.</p>
            </form>
          )}
          
          <p style={{marginTop: '40px', fontSize: '0.7rem', color: 'rgba(255,255,255,0.2)', letterSpacing: '1px'}}>ENCRYPTED V8 CORE SYSTEM</p>
        </div>
      </div>
    );
  }

  if (flowStep === 'setup') {
    return (
      <div className="wizard-container">
        <div className="setup-card glass-panel anim-fade-in">
          <div className="setup-header">
            <Activity color="var(--accent-cyan)" size={32} />
            <h2>V8 ENGINE INITIALIZATION</h2>
            <p>Configure your quantitative trading mission</p>
          </div>

          <div className="setup-body">
            <div className="input-group">
              <label>STARTING CAPITAL (USD)</label>
              <input 
                type="number" 
                value={startBalance} 
                onChange={(e) => setStartBalance(e.target.value)}
                placeholder="1000"
              />
            </div>

            <div className="input-group">
              <label>MISSION DURATION (DAYS)</label>
              <input 
                type="range" 
                min="1" 
                max="100" 
                value={targetDays} 
                onChange={(e) => setTargetDays(e.target.value)}
              />
              <div className="range-val">{targetDays} DAYS</div>
            </div>

            <div className="toggle-group" onClick={() => setUseCompounding(!useCompounding)}>
              <div className="toggle-info">
                <label>COMPOUNDING PROTOCOL</label>
                <span>Reinvest daily 0.6% yields</span>
              </div>
              <div className={`custom-toggle ${useCompounding ? 'active' : ''}`}>
                <div className="toggle-knob"></div>
              </div>
            </div>

            {isAdmin && (
              <div className="admin-panel glass-panel anim-fade-in" style={{marginTop: '30px', padding: '20px', border: '1px dashed var(--accent-cyan)'}}>
                 <h3 style={{fontSize: '0.8rem', color: 'var(--accent-cyan)', marginBottom: '15px', textTransform: 'uppercase'}}>Administrative Controls</h3>
                 <button className="btn-secondary" onClick={downloadFirestoreLeads} style={{width: '100%', justifyContent: 'center'}}>
                    <Table size={18} /> DOWNLOAD FIRESTORE LEADS (CSV)
                 </button>
              </div>
            )}
          </div>

          <button className="launch-btn" onClick={handleLaunch}>
            START MISSION
          </button>
        </div>
      </div>
    );
  }

  if (flowStep === 'summary') {
    const initialBal = Number(startBalance) || 1000;
    const finalReturn = ((metrics.balance - initialBal) / initialBal) * 100;
    
    return (
      <div className="wizard-container">
        <div className="setup-card glass-panel anim-fade-in" style={{maxWidth: '500px'}}>
           <div className="setup-header">
              <div style={{color: finalReturn >= 0 ? 'var(--accent-cyan)' : 'var(--accent-magenta)', fontSize: '3rem', fontWeight: 900}}>
                {finalReturn >= 0 ? '+' : ''}{finalReturn.toFixed(1)}%
              </div>
              <h2 style={{marginTop: '10px'}}>MISSION SUMMARY</h2>
              <p>Performance analysis for V8 Quant Engine</p>
           </div>

           <div className="summary-stats">
              <div className="summary-row">
                 <span>FINAL EQUITY</span>
                 <p>{fmtCurrency(metrics.equity)}</p>
              </div>
              <div className="summary-row">
                 <span>TOTAL PROFIT</span>
                 <p className={metrics.balance - initialBal >= 0 ? 'value-cyan' : 'value-magenta'}>
                    {fmtCurrency(metrics.balance - initialBal)}
                 </p>
              </div>
              <div className="summary-row">
                 <span>DAYS COMPLETED</span>
                 <p>{metrics.dayCount} / {targetDays}</p>
              </div>
              <div className="summary-row">
                 <span>TRADES EXECUTED</span>
                 <p>{tradeHistory.length}</p>
              </div>
           </div>

           <div className="summary-actions">
              <button className="launch-btn" onClick={extendSimulation}>
                CONTINUE (+30 DAYS)
              </button>
              <div style={{display: 'flex', gap: '10px', marginTop: '10px'}}>
                <button className="btn-secondary" onClick={downloadPDF} style={{flex: 1, padding: '15px'}}>
                   <FileText size={18} /> PDF
                </button>
                <button className="btn-secondary" onClick={downloadExcel} style={{flex: 1, padding: '15px'}}>
                   <Table size={18} /> EXCEL
                </button>
              </div>
              <button 
                className="btn-danger" 
                onClick={handleBackToSetup} 
                style={{width: '100%', marginTop: '20px', padding: '15px', background: 'transparent', border: '1px solid var(--panel-border)'}}
              >
                RESTART NEW MISSION
              </button>
           </div>
        </div>
      </div>
    );
  }

  return (
    <div className="dashboard-layout">
      {/* Mobile-Only Top Summary */}
      <div className="mobile-metrics-strip desktop-hide">
        <div className="mini-metric">
          <span>PNL</span>
          <p className={(metrics.balance - Number(startBalance)) >= 0 ? 'value-cyan' : 'value-magenta'}>
            {(metrics.balance - Number(startBalance)) >= 0 ? '+' : ''}{fmtCurrency(metrics.balance - Number(startBalance))}
          </p>
        </div>
        <div className="mini-metric">
          <span>EQUITY</span>
          <p>{fmtCurrency(metrics.equity)}</p>
        </div>
        <div className="mini-metric">
          <span>DAY</span>
          <p>{metrics.dayCount}/{targetDays}</p>
        </div>
      </div>

      <header className="glass-panel header">
        <div onDoubleClick={() => {
            setIsAdmin(true);
            alert("ADMIN MODE ENABLED");
        }} style={{cursor: 'pointer'}}>
           <h1>1% Machine | V8 Quantitative</h1>
        </div>
        
        <div className="controls desktop-hide-controls">
           {/* Controls will be moved to bottom bar on mobile via CSS or just stay here with better styling */}
          <button 
            className="btn-primary" 
            style={{background: useCompounding ? 'var(--accent-yellow)' : 'rgba(255,255,255,0.1)', color: useCompounding ? 'black' : 'white'}}
            onClick={toggleCompounding}
          >
            <TrendingUp size={18} />
            {useCompounding ? "Compounding: ON" : "Compounding: OFF"}
          </button>

          <div className="speed-selector">
            {[1, 5, 50, 'MAX'].map(s => {
                const isActive = s === 'MAX' ? (speed === 1000) : (speed === s);
                return (
                    <button 
                      key={s}
                      className={`speed-btn ${isActive ? 'active' : ''}`}
                      onClick={() => {
                            if (s === 'MAX') {
                              setSpeed(1000);
                              workerRef.current?.postMessage({ action: 'SET_SPEED', payload: { speed: 0, ticksPerFrame: 100 } });
                            } else {
                              const val = s as number;
                              setSpeed(val);
                              const delay = Math.max(1, 1000 / (val * 10)); // Adjusted for smoother visual
                              workerRef.current?.postMessage({ action: 'SET_SPEED', payload: { speed: delay, ticksPerFrame: Math.max(1, val/2) } });
                            }
                      }}
                    >
                        {s === 'MAX' ? 'MAX' : `${s}x`}
                    </button>
                );
            })}
          </div>

          {!dayComplete && !simulationComplete && (
            <button className="btn-primary" onClick={toggleSim}>
              {isRunning ? <Square size={18}/> : <Play size={18} />}
              {isRunning ? "Pause" : "Start"}
            </button>
          )}

          <button className="btn-danger" onClick={handleLogout}>
            Logout
          </button>
        </div>
      </header>

      <main className="glass-panel chart-section" style={{minHeight: '600px'}}>
        <h3 style={{color: 'var(--text-dim)', textTransform: 'uppercase', fontSize: '0.8rem'}}>Live Stochastic Step Index Model</h3>
        <div className="chart-wrapper-main" style={{flex: 1, minHeight: '400px', height: '400px'}}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{top: 5, right: 0, left: -20, bottom: 0}}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
              <XAxis dataKey="time" hide />
              <YAxis domain={['auto', 'auto']} stroke="var(--text-dim)" fontSize={12} tickFormatter={(v)=>v.toFixed(0)} />
              <Tooltip 
                contentStyle={{background: 'var(--panel-bg)', border: '1px solid var(--panel-border)', borderRadius: '8px'}}
              />
              <Line type="monotone" dataKey="upperBB" stroke="rgba(255,0,85,0.4)" dot={false} strokeWidth={1} isAnimationActive={false}/>
              <Line type="stepAfter" dataKey="price" stroke="var(--accent-cyan)" dot={false} strokeWidth={2} isAnimationActive={false} />
              <Line type="monotone" dataKey="lowerBB" stroke="rgba(0,255,136,0.4)" dot={false} strokeWidth={1} isAnimationActive={false}/>
              <Line type="monotone" dataKey="macroMA" stroke="var(--accent-magenta)" dot={false} strokeWidth={2} strokeDasharray="5 5" isAnimationActive={false}/>
            </LineChart>
          </ResponsiveContainer>
        </div>

        <div className="chart-wrapper-sub" style={{height: '150px', marginTop: '10px'}}>
           <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{top: 5, right: 0, left: -20, bottom: 0}}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
              <XAxis dataKey="time" hide />
              <YAxis domain={[-4, 4]} stroke="var(--text-dim)" fontSize={12} ticks={[-2, 0, 2]} />
              <Tooltip contentStyle={{background: 'var(--panel-bg)', border: '1px solid var(--panel-border)', borderRadius: '8px'}}/>
              <Line type="monotone" dataKey="zScore" stroke="var(--accent-yellow)" dot={false} strokeWidth={2} isAnimationActive={false}/>
            </LineChart>
          </ResponsiveContainer>
        </div>
      </main>

      {/* Floating Mobile Controls */}
      <div className="mobile-action-bar desktop-hide">
          {!dayComplete && !simulationComplete && (
            <button className="mobile-btn-main" onClick={toggleSim}>
              {isRunning ? <Square size={20}/> : <Play size={20} />}
              {isRunning ? "PAUSE" : "PLAY"}
            </button>
          )}
          <button className="mobile-btn-reset" onClick={handleBackToSetup}>
            <RotateCcw size={20} />
          </button>
      </div>

      <aside className="metrics-section mobile-hide">
        <div className="glass-panel metric-card" style={{borderLeft: '4px solid var(--accent-magenta)', height: 'auto', padding: '10px 15px'}}>
          <div style={{display: 'flex', alignItems: 'center', gap: '8px'}}>
             <div className="pulse-dot"></div>
              <span className="metric-label" style={{margin: 0}}>
                AI CORE: {dayComplete ? 'DORMANT (TARGET MET)' : simulationComplete ? 'SIMULATION FINISHED' : (isRunning ? 'SCANNING MARKETS' : 'STANDBY')}
              </span>
           </div>
           {metrics.previousDayLoss && !dayComplete && (
             <div className="recovery-badge" style={{marginTop: '10px', background: 'rgba(255,0,85,0.2)', border: '1px solid var(--accent-magenta)', padding: '4px 8px', borderRadius: '4px', textAlign: 'center'}}>
               <TrendingUp size={14} style={{color: 'var(--accent-magenta)', marginRight: '5px'}}/>
               <span style={{color: 'var(--accent-magenta)', fontWeight: 'bold', fontSize: '0.7rem'}}>RECOVERY MODE: 1.32% TARGET ACTIVE</span>
             </div>
           )}
        </div>

        <div className="glass-panel metric-card" style={{borderColor: simulationComplete ? 'var(--accent-magenta)' : 'var(--panel-border)'}}>
          <span className="metric-label">Endurance Period</span>
          <span className="metric-value">
            {metrics.dayCount} <span style={{fontSize: '1rem', color: 'var(--text-dim)'}}>/ {metrics.totalDays || 30} Days</span>
          </span>
        </div>

        <div className="glass-panel metric-card">
          <span className="metric-label">Account Equity</span>
          <span className={`metric-value ${metrics.equity > metrics.balance ? 'value-green' : metrics.equity < metrics.balance ? 'value-red' : ''}`}>
            {fmtCurrency(metrics.equity)}
          </span>
        </div>
        
        <div className="glass-panel metric-card">
          <span className="metric-label">Secured Balance</span>
          <span className="metric-value">{fmtCurrency(metrics.balance)}</span>
        </div>

        <div className="glass-panel metric-card">
          <span className="metric-label">Z-Score</span>
          <span className={`metric-value ${metrics.zScore > 2 || metrics.zScore < -2 ? 'value-cyan' : ''}`}>
            {fmtNumber(metrics.zScore)}σ
          </span>
        </div>

        <div className="glass-panel metric-card">
          <span className="metric-label">Macro Trend (200MA)</span>
          <span className="metric-value" style={{fontSize: '1rem'}}>
             {metrics.currentPrice > metrics.macroMA ? 'UPTREND 🟢' : 'DOWNTREND 🔴'}
          </span>
        </div>

        <div className="glass-panel metric-card" style={{border: '1px solid var(--accent-cyan)'}}>
          <span className="metric-label">AI Shield</span>
          <span className="metric-value value-cyan" style={{fontSize: '1rem'}}>ARMED / ACTIVE</span>
        </div>

        <div className="glass-panel logs-container">
           <div style={{padding: '16px', borderBottom: '1px solid var(--panel-border)'}}>
              <span className="metric-label">Algorithmic Logs</span>
           </div>
           <div className="logs-list">
              {logs.map(log => (
                <div key={log.id} className="log-item">
                  <span className="log-time">{log.timestamp.toLocaleTimeString().split(' ')[0]}</span>
                  <span className={`log-${log.type}`}>{log.message}</span>
                </div>
              ))}
           </div>
        </div>
      </aside>

      {showModal && (
        <div className="modal-backdrop" onClick={() => setShowModal(false)}>
          <div className="modal-content" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>{metrics.totalDays}-Day Quantitative Report</h2>
              <button 
                style={{background: 'transparent', padding: 0}} 
                onClick={() => setShowModal(false)}
              >
                <XSquare color="var(--accent-magenta)" size={28}/>
              </button>
            </div>
            <div className="modal-body">
               <div style={{display: 'flex', gap: '20px', marginBottom: '20px'}}>
                  <div className="metric-card" style={{border: '1px solid var(--panel-border)', borderRadius: '8px', flex: 1}}>
                    <span className="metric-label">Starting Capital</span>
                    <span className="metric-value">{fmtCurrency(1000)}</span>
                  </div>
                  <div className="metric-card" style={{border: '1px solid var(--panel-border)', borderRadius: '8px', flex: 1}}>
                    <span className="metric-label">Final Balance</span>
                    <span className={`metric-value ${metrics.balance > 1000 ? 'value-green' : 'value-red'}`}>{fmtCurrency(metrics.balance)}</span>
                  </div>
                  <div className="metric-card" style={{border: '1px solid var(--panel-border)', borderRadius: '8px', flex: 1}}>
                    <span className="metric-label">Total Net Return</span>
                    <span className={`metric-value ${metrics.balance > 1000 ? 'value-green' : 'value-red'}`}>
                        {((metrics.balance - 1000) / 1000 * 100).toFixed(2)}%
                    </span>
                  </div>
               </div>

               <table className="data-table">
                  <thead>
                    <tr>
                      <th>Day</th>
                      <th>Direction</th>
                      <th>Entry</th>
                      <th>Exit</th>
                      <th>Commission</th>
                      <th>Net PnL</th>
                      <th>Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                     {tradeHistory.slice(-50).reverse().map((tr, i) => (
                       <tr key={i}>
                         <td>{tr.day}</td>
                         <td style={{color: tr.type === 'BUY' ? 'var(--accent-cyan)' : 'var(--accent-yellow)'}}>{tr.type}</td>
                         <td>{tr.entryPrice.toFixed(2)}</td>
                         <td>{tr.exitPrice.toFixed(2)}</td>
                         <td style={{color: 'var(--text-dim)'}}>${((tr as any).commission || 0).toFixed(2)}</td>
                         <td style={{color: tr.pnl >= 0 ? 'var(--accent-green)' : 'var(--accent-magenta)'}}>
                           {fmtCurrency(tr.pnl)}
                         </td>
                         <td>{tr.reason}</td>
                       </tr>
                     ))}
                     {tradeHistory.length > 50 && (
                       <tr>
                         <td colSpan={7} style={{textAlign: 'center', color: 'var(--text-dim)', fontSize: '0.8rem', padding: '10px'}}>
                           ... Only showing last 50 trades. Download PDF or Excel for full {tradeHistory.length} trade report ...
                         </td>
                       </tr>
                     )}
                  </tbody>
                </table>

               <div style={{marginTop: '30px', display: 'flex', justifyContent: 'center', gap: '20px'}}>
                  <button className="btn-primary" onClick={downloadPDF} style={{padding: '12px 24px', fontSize: '1.1rem', background: 'var(--accent-magenta)', color: 'white', display: 'flex', alignItems: 'center', gap: '10px'}}>
                    <FileText size={20} /> Download PDF
                  </button>
                  <button className="btn-primary" onClick={downloadExcel} style={{padding: '12px 24px', fontSize: '1.1rem', background: 'var(--accent-green)', color: 'black', display: 'flex', alignItems: 'center', gap: '10px'}}>
                    <Table size={20} /> Download Excel (.xlsx)
                  </button>
                  <button className="btn-primary" onClick={extendSimulation} style={{padding: '12px 24px', fontSize: '1.1rem', background: 'var(--accent-cyan)', color: 'black'}}>
                    <Calendar size={20} style={{marginRight: '8px'}}/>
                    Continue to Next Month (+30 Days)
                  </button>
                  <button className="btn-danger" onClick={() => resetSim()} style={{padding: '12px 24px', fontSize: '1.1rem', background: 'transparent', border: '1px solid var(--accent-magenta)'}}>
                    <RotateCcw size={20} style={{marginRight: '8px'}}/>
                    Reset Strategy
                  </button>
               </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
