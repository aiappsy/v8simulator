
import { QuantitativeSimulator } from './simulator';

let sim = new QuantitativeSimulator();
let isRunning = false;
let speed = 1; // logical iteration delay
let ticksToRunPerVisual = 10; // Batch size for turbo
let lastPostTime = 0;
let lastTickData: any = null;

self.onmessage = (e) => {
    const { action, payload } = e.data;

    switch (action) {
        case 'START':
            if (!isRunning) {
                isRunning = true;
                runLoop();
            }
            break;
        case 'PAUSE':
            isRunning = false;
            break;
        case 'RESET':
            isRunning = false;
            sim.reset(payload.initialBalance, payload.totalDays || 30);
            sim.useCompounding = payload.useCompounding;
            lastTickData = null;
            postState(true); 
            break;
        case 'SET_SPEED':
            speed = payload.speed;
            ticksToRunPerVisual = payload.ticksPerFrame || 1;
            break;
        case 'SET_AUTO_PILOT':
            sim.isAutoPilot = payload.value;
            break;
        case 'SET_COMPOUNDING':
            sim.useCompounding = payload.value;
            break;
        case 'SET_REGIME':
            sim.macroRegime = payload.value;
            break;
        case 'START_NEXT_DAY':
            sim.startNextDay();
            if (!isRunning) {
                isRunning = true;
                runLoop();
            }
            break;
        case 'EXTEND_SIMULATION':
            sim.extendSimulation(payload.days || 30);
            if (!isRunning) {
                isRunning = true;
                runLoop();
            }
            break;
    }
};

function postState(forceFull = false) {
    const now = Date.now();
    if (!forceFull && (now - lastPostTime < 250)) return; // 4 FPS for endurance stability
    
    lastPostTime = now;

    self.postMessage({
        type: forceFull ? 'STATE_UPDATE' : 'TICK',
        data: {
            tick: lastTickData,
            metrics: {
                balance: sim.balance,
                equity: sim.equity,
                zScore: sim.zScoreHistory[sim.zScoreHistory.length - 1] || 0,
                currentPrice: sim.currentPrice,
                dayCount: sim.dayCount,
                totalDays: sim.totalDays,
                macroMA: sim.currentPrice > 0 ? (sim as any).getMA(200) : 10000 
            },
            regime: sim.macroRegime,
            logs: sim.logs.slice(0, 30),
            dayComplete: sim.dayComplete,
            simulationComplete: sim.simulationComplete,
            tradeHistory: (forceFull || sim.dayComplete || sim.simulationComplete) ? [...sim.tradeHistory] : undefined
        }
    });
}

function runLoop() {
    if (!isRunning) return;

    try {
        let iterations = 0;
        let batchSize = speed <= 10 ? ticksToRunPerVisual * 2 : ticksToRunPerVisual;
        batchSize = Math.min(batchSize, 100); // Absolute safety cap
        
        while (iterations < batchSize) {
            lastTickData = sim.tick();
            
            // V8 Intelligence: Auto-Regime Detection
            const ma = (sim as any).getMA(200);
            let nextRegime = 'INSTITUTIONAL_SIDEWAYS';
            const vix = (sim.zScoreHistory[sim.zScoreHistory.length-1] || 0) * 2.5;

            if (Math.abs(vix) > 6.0) nextRegime = 'DANGEROUS_VOL';
            else if (sim.currentPrice > ma + 10) nextRegime = 'STRUCTURAL_BULL';
            else if (sim.currentPrice < ma - 10) nextRegime = 'STRUCTURAL_BEAR';
            
            if (nextRegime !== sim.macroRegime) {
                sim.macroRegime = nextRegime as any;
            }

            iterations++;
            // Safety break if simulation ends mid-batch
            if (sim.simulationComplete || (sim.dayComplete && !sim.isAutoPilot)) {
                isRunning = false;
                break;
            }
        }

        postState(sim.dayComplete || sim.simulationComplete);

        if (isRunning) {
            // Adaptive delay: smaller delay if we need more speed
            const nextDelay = speed <= 10 ? 1 : speed; 
            setTimeout(runLoop, nextDelay);
        }
    } catch (e) {
        console.error("Simulation Engine Crash:", e);
        isRunning = false;
        self.postMessage({ type: 'ERROR', message: "Engine Failure. Please Reset." });
    }
}
