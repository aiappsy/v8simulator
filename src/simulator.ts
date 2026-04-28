// 1% Machine Quantitative Web Simulator Engine
import { AI_WEIGHTS } from './ai_weights';

class AIEngine {
    static relu(x: number[]): number[] {
        return x.map(v => Math.max(0, v));
    }
    static dot(x: number[], w: number[][], b: number[]): number[] {
        const out = new Array(b.length).fill(0);
        for (let c = 0; c < b.length; c++) {
            let sum = b[c];
            for (let d = 0; d < x.length; d++) {
                sum += x[d] * w[d][c];
            }
            out[c] = sum;
        }
        return out;
    }
    static sigmoid(x: number): number {
        return 1 / (1 + Math.exp(-x));
    }

    static predict(zScore: number, velocity: number, macroTrend: number, volatilityIndex: number): number {
        try {
            const x = [zScore, velocity, macroTrend * 100, volatilityIndex * 100];
            let h1 = this.relu(this.dot(x, AI_WEIGHTS.layer1_W, AI_WEIGHTS.layer1_b));
            let h2 = this.relu(this.dot(h1, AI_WEIGHTS.layer2_W, AI_WEIGHTS.layer2_b));
            let out = this.dot(h2, AI_WEIGHTS.output_W, AI_WEIGHTS.output_b)[0];
            
            if (isNaN(out) || !isFinite(out)) return 0; // Neutral fallback
            
            const val = Math.round(this.sigmoid(out));
            return val;
        } catch (e) {
            return 0; // Safe default
        }
    }
}

export type Position = {
    type: 'BUY' | 'SELL';
    price: number;
    volume: number;
    stopLoss: number;
    takeProfit: number;
};

export type TradeRecord = {
    day: number;
    type: 'BUY' | 'SELL';
    entryPrice: number;
    exitPrice: number;
    volume: number;
    commission: number;
    pnl: number;
    reason: string;
};

export type TickData = {
    time: number;
    price: number;
    ma: number;
    upperBB: number;
    lowerBB: number;
    macroMA: number;
    zScore: number;
    equity: number;
    balance: number;
    dayComplete: boolean;
    dayCount: number;
    totalDays: number;
    simulationComplete: boolean;
    previousDayLoss: boolean;
};

export type LogMessage = {
    id: number;
    timestamp: Date;
    type: 'info' | 'profit' | 'loss' | 'enter_buy' | 'enter_sell' | 'exit';
    message: string;
};

export class QuantitativeSimulator {
    balance: number = 1000.0;
    startBalance: number = 1000.0;
    initialBalance: number = 1000.0; 
    currentPrice: number = 10000.0;
    prices: number[] = [];
    zScoreHistory: number[] = [0, 0, 0];
    positions: Position[] = [];
    tradeHistory: TradeRecord[] = [];
    tickCounter: number = 0;
    dayTickCounter: number = 0;
    logs: LogMessage[] = [];
    logIdCounter: number = 0;
    patienceCounter: number = 0; 

    // Config
    useCompounding: boolean = true;
    isAutoPilot: boolean = true;
    dayComplete: boolean = false;
    dayCount: number = 1;
    totalDays: number = 30;
    simulationComplete: boolean = false;
    macroRegime: 'STRUCTURAL_BULL' | 'STRUCTURAL_BEAR' | 'INSTITUTIONAL_SIDEWAYS' | 'DANGEROUS_VOL' = 'INSTITUTIONAL_SIDEWAYS';
    dayCooldown: number = 0; 
    previousDayLoss: boolean = false;

    // Institutional Parameters (Hardcoded to V8 Ultra Spec)
    readonly DAILY_LOSS_LIMIT = 0.02;     // 2% Hard Stop
    readonly ATR_PERIOD = 14;
    readonly STOP_LOSS_ATR = 3.0;        // Hard Exit
    readonly TRAILING_ACT_ATR = 1.5;     // Activation
    readonly TRAILING_DIST_ATR = 1.0;    // Distance
    readonly MAX_GRID_LAYERS = 4;
    readonly GRID_DISTANCE_ATR = 2.0;
    readonly GRID_MARTINGALE = 1.5;

    // Deriv Step Index Realistic Specs
    readonly STEP_SIZE = 0.1;           // Fixed 0.1 step index
    readonly SPREAD = 0.1;              // 1 full step spread (realistic for Deriv)
    readonly COMMISSION_PER_LOT = 0.05; // Per side ($0.10 round turn)

    get equity(): number {
        let openPnl = 0;
        for (const p of this.positions) {
            // Apply Spread and Commission cost to floating PnL for realism
            if (p.type === 'BUY') {
                openPnl += (this.currentPrice - p.price) * p.volume;
            } else {
                openPnl += (p.price - this.currentPrice) * p.volume;
            }
            // Real-time equity deduction for "Exit Spread" and Commissions
            openPnl -= (this.SPREAD / 2 * p.volume); 
            openPnl -= (this.COMMISSION_PER_LOT * p.volume);
        }
        return this.balance + openPnl;
    }

    constructor(initialBalance: number = 1000.0) {
        this.balance = initialBalance;
        this.startBalance = initialBalance;
        this.initialBalance = initialBalance;
        this.resetInternalState();
    }

    private logMsg(type: LogMessage['type'], message: string) {
        this.logs.unshift({
            id: ++this.logIdCounter,
            timestamp: new Date(),
            type,
            message
        });
        if (this.logs.length > 50) this.logs.pop();
    }

    private resetInternalState() {
        this.prices = [];
        this.positions = [];
        this.tradeHistory = [];
        this.tickCounter = 0;
        this.currentPrice = 10000.0;
        this.zScoreHistory = [0, 0, 0];
        this.dayComplete = false;
        this.dayCount = 1;
        this.simulationComplete = false;
        
        for (let i = 0; i < 200; i++) this.generatePrice();
    }

    public reset(initialBalance: number, totalDays: number) {
        this.initialBalance = initialBalance;
        this.balance = initialBalance;
        this.startBalance = initialBalance;
        this.totalDays = totalDays;
        this.resetInternalState();
        this.logMsg('info', `🔄 V8 ENGINE ARMED | Mission: ${totalDays} Days | Capital: $${initialBalance}`);
    }

    private generatePrice(): number {
        // Deriv Step Index 0.1 Logic
        // 50/50 chance of moving 0.1 up or down, plus a small stochastic drift
        const mean = 10000.0;
        const driftStrength = 0.001; 
        
        const drift = (mean - this.currentPrice) * driftStrength;
        const probUp = 0.5 + drift;
        
        const move = Math.random() < probUp ? this.STEP_SIZE : -this.STEP_SIZE;
        this.currentPrice = Math.round((this.currentPrice + move) * 10) / 10;
        
        this.prices.push(this.currentPrice);
        if (this.prices.length > 500) this.prices.shift(); 
        return this.currentPrice;
    }

    public getMA(period: number): number {
        if (this.prices.length === 0) return 0;
        const slice = this.prices.slice(-period);
        return slice.reduce((a, b) => a + b, 0) / slice.length;
    }

    private getStdDev(ma: number, period: number): number {
        const prices = this.prices.slice(-period);
        if (prices.length < period) return 0.001; 
        const variance = prices.reduce((a, b) => a + Math.pow(b - ma, 2), 0) / prices.length;
        return Math.max(Math.sqrt(variance), 0.001);
    }

    public getATR(): number {
        if (this.prices.length < this.ATR_PERIOD + 1) return 10;
        let sumTR = 0;
        for (let i = 1; i <= this.ATR_PERIOD; i++) {
            const high = Math.max(this.prices[this.prices.length - i], this.prices[this.prices.length - i - 1]);
            const low = Math.min(this.prices[this.prices.length - i], this.prices[this.prices.length - i - 1]);
            sumTR += (high - low);
        }
        return sumTR / this.ATR_PERIOD;
    }

    private isDecelerating(zCurrent: number, isShort: boolean): boolean {
        if (this.zScoreHistory.length < 3) return true;
        const z_t = zCurrent;
        const z_t1 = this.zScoreHistory[this.zScoreHistory.length - 2];
        const z_t2 = this.zScoreHistory[this.zScoreHistory.length - 3];
        const vCurrent = z_t - z_t1;
        const vPrevious = z_t1 - z_t2;
        const accel = vCurrent - vPrevious;

        if (isShort) {
            if (vCurrent < 0.0) return true;
            if (accel < -0.1) return true;
            return false;
        } else {
            if (vCurrent > 0.0) return true;
            if (accel > 0.1) return true;
            return false;
        }
    }

    startNextDay() {
        if (this.dayCount >= this.totalDays) return;
        this.dayComplete = false;
        this.dayCount++;
        this.dayCooldown = 0;
        this.startBalance = this.balance;
        this.dayTickCounter = 0;
        const targetDesc = this.previousDayLoss ? "1.32% RECOVERY" : "0.66% STANDARD";
        this.logMsg('info', `🌅 Day ${this.dayCount}/${this.totalDays} | Target: ${targetDesc} | Equity: $${this.startBalance.toFixed(2)}`);
        this.patienceCounter = 0; 
    }

    private closeAllPositions(reason: string) {
        for (const p of this.positions) {
            let pnl = 0;
            if (p.type === 'BUY') pnl = (this.currentPrice - p.price) * p.volume;
            else pnl = (p.price - this.currentPrice) * p.volume;
            
            const comm = (this.COMMISSION_PER_LOT * 2 * p.volume);
            pnl -= (this.SPREAD / 2 * p.volume); 
            pnl -= comm;

            this.tradeHistory.push({
                day: this.dayCount,
                type: p.type,
                entryPrice: p.price,
                exitPrice: this.currentPrice,
                volume: p.volume,
                commission: comm,
                pnl: pnl,
                reason: reason
            });
        }
        this.positions = [];
    }

    extendSimulation(days: number = 30) {
        this.totalDays += days;
        this.simulationComplete = false;
        this.dayCooldown = 0;
        this.logMsg('info', `📅 Simulation Extended by ${days} Days (New Target: Day ${this.totalDays})`);
    }

    tick(): TickData | null {
        if (this.dayComplete && !this.simulationComplete && this.isAutoPilot) {
            this.dayCooldown++;
            if (this.dayCooldown > 20) {
                this.startNextDay();
            } else {
                return null;
            }
        }

        if (this.dayComplete || this.simulationComplete) return null;

        this.generatePrice();
        this.tickCounter++;
        this.dayTickCounter++;
 
        const ma = this.getMA(200); // 200 period MA for Step Index stability
        const std = this.getStdDev(ma, 200);
        const macroMA = this.getMA(500); 
        const atr = this.getATR();
        
        let zScore = 0;
        const volatilityFloor = 0.1; // Prevent division by nearly zero
        if (std > volatilityFloor) {
            zScore = (this.currentPrice - ma) / std;
        }
        
        // Clamp Z-Score to prevent AI weight overflow
        zScore = Math.max(-10, Math.min(10, zScore));

        const velocity = zScore - (this.zScoreHistory[this.zScoreHistory.length - 1] || 0);
        const macroTrend = (this.currentPrice - macroMA) / macroMA;
        const volatilityIndex = std / ma;

        this.zScoreHistory.push(zScore);
        if (this.zScoreHistory.length > 5) this.zScoreHistory.shift();

        let smoothedZ = zScore;
        if (this.zScoreHistory.length >= 3) {
            const z1 = this.zScoreHistory[this.zScoreHistory.length - 1];
            const z2 = this.zScoreHistory[this.zScoreHistory.length - 2];
            const z3 = this.zScoreHistory[this.zScoreHistory.length - 3];
            smoothedZ = (z1 * 0.5) + (z2 * 0.3) + (z3 * 0.2);
        }

        const isAISafe = AIEngine.predict(zScore, velocity, macroTrend, volatilityIndex) === 1;

        let openPnl = 0;
        for (let i = this.positions.length - 1; i >= 0; i--) {
            const p = this.positions[i];
            let currentPnl = p.type === 'BUY' ? (this.currentPrice - p.price) * p.volume : (p.price - this.currentPrice) * p.volume;
            
            // Floating exit cost
            currentPnl -= (this.SPREAD / 2 * p.volume);
            currentPnl -= (this.COMMISSION_PER_LOT * p.volume); // Half commission for floating
            
            openPnl += currentPnl;

            if (p.type === 'BUY' && this.currentPrice <= p.stopLoss) {
                this.closeAllPositions('Hard SL Hit');
                this.logMsg('loss', `❌ Hard Stop Hit @ ${this.currentPrice.toFixed(2)}`);
                break;
            } 
            if (p.type === 'SELL' && this.currentPrice >= p.stopLoss) {
                this.closeAllPositions('Hard SL Hit');
                this.logMsg('loss', `❌ Hard Stop Hit @ ${this.currentPrice.toFixed(2)}`);
                break;
            }

            if (p.type === 'BUY') {
                const trailPrice = this.currentPrice - (atr * this.TRAILING_DIST_ATR);
                if (this.currentPrice > p.price + (atr * this.TRAILING_ACT_ATR)) {
                    if (trailPrice > p.stopLoss) p.stopLoss = trailPrice;
                }
            } else {
                const trailPrice = this.currentPrice + (atr * this.TRAILING_DIST_ATR);
                if (this.currentPrice < p.price - (atr * this.TRAILING_ACT_ATR)) {
                    if (trailPrice < p.stopLoss || p.stopLoss === 0) p.stopLoss = trailPrice;
                }
            }
        }

        const equity = this.balance + openPnl;
        const pnlDec = (equity - this.startBalance) / this.startBalance;

        const dailyTargetPercent = this.previousDayLoss ? 0.0132 : 0.0066;
        if (pnlDec >= dailyTargetPercent) {
            this.closeAllPositions('Target Met');
            this.balance = equity;
            this.dayComplete = true;
            this.previousDayLoss = false;
            this.logMsg('profit', `🎯 TARGET REACHED. Day Complete.`);
            if (this.dayCount >= this.totalDays) this.simulationComplete = true;
        } else if (pnlDec <= -this.DAILY_LOSS_LIMIT) {
            this.closeAllPositions('Risk Threshold');
            this.balance = equity;
            this.dayComplete = true;
            this.previousDayLoss = true;
            this.logMsg('loss', `❌ KILLSWITCH Hit. Recovery Scheduled.`);
            if (this.dayCount >= this.totalDays) this.simulationComplete = true;
        } else {
            const BASE_ENTRY = 1.8;
            const volRatio = (atr / this.currentPrice) * 100.0;
            
            let dynamicZ = BASE_ENTRY;
            if (volRatio > 0.5) dynamicZ += 1.0; 
            else if (Math.abs(macroTrend) < 0.001) dynamicZ -= 0.3; 

            if (this.positions.length === 0) {
                const riskPercent = 0.005;
                const volume = (this.balance * riskPercent) / (atr * this.STOP_LOSS_ATR);
                
                if (zScore > dynamicZ && smoothedZ > 1.2 && isAISafe && this.currentPrice < macroMA) {
                    const entryPrice = this.currentPrice - (this.SPREAD / 2); // SELL at BID
                    const sl = entryPrice + (atr * this.STOP_LOSS_ATR);
                    this.positions.push({ type: 'SELL', price: entryPrice, volume, stopLoss: sl, takeProfit: 0 });
                    this.logMsg('enter_sell', `📉 SELL @ ${entryPrice.toFixed(2)}`);
                } else if (zScore < -dynamicZ && smoothedZ < -1.2 && isAISafe && this.currentPrice > macroMA) {
                    const entryPrice = this.currentPrice + (this.SPREAD / 2); // BUY at ASK
                    const sl = entryPrice - (atr * this.STOP_LOSS_ATR);
                    this.positions.push({ type: 'BUY', price: entryPrice, volume, stopLoss: sl, takeProfit: 0 });
                    this.logMsg('enter_buy', `📈 BUY @ ${entryPrice.toFixed(2)}`);
                }
            } else if (this.positions.length < this.MAX_GRID_LAYERS) {
                const lastPos = this.positions[this.positions.length-1];
                const dist = Math.abs(this.currentPrice - lastPos.price);
                if (dist > atr * this.GRID_DISTANCE_ATR) {
                    const newVol = lastPos.volume * this.GRID_MARTINGALE;
                    const type = lastPos.type;
                    const entryPrice = type === 'BUY' ? this.currentPrice + (this.SPREAD / 2) : this.currentPrice - (this.SPREAD / 2);
                    const sl = type === 'BUY' ? entryPrice - (atr * this.STOP_LOSS_ATR) : entryPrice + (atr * this.STOP_LOSS_ATR);
                    
                    if ((type === 'BUY' && entryPrice < lastPos.price) || (type === 'SELL' && entryPrice > lastPos.price)) {
                        this.positions.push({ type, price: entryPrice, volume: newVol, stopLoss: sl, takeProfit: 0 });
                        this.logMsg('info', `🛡️ Grid Layer ${this.positions.length} Added`);
                    }
                }
            }

            if (this.positions.length > 0) {
                const isDecel = this.isDecelerating(zScore, this.positions[0].type === 'SELL');
                if (Math.abs(zScore) < 0.2 || (openPnl > 0 && isDecel)) {
                    this.closeAllPositions('Reversion');
                    this.balance = equity;
                }
            }

            if (this.dayTickCounter > 10000) { // Increased for 0.1 step frequency
                this.closeAllPositions('Time Limit');
                this.balance = equity;
                this.dayComplete = true;
                if (this.dayCount >= this.totalDays) this.simulationComplete = true;
            }
        }

        return {
            time: Date.now(),
            price: this.currentPrice,
            ma: ma,
            macroMA: macroMA,
            upperBB: ma + (std * 2),
            lowerBB: ma - (std * 2),
            zScore: zScore,
            equity: equity,
            balance: this.balance,
            dayComplete: this.dayComplete,
            dayCount: this.dayCount,
            totalDays: this.totalDays,
            simulationComplete: this.simulationComplete,
            previousDayLoss: this.previousDayLoss
        };
    }
}
