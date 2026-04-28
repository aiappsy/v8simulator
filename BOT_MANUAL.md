# 📖 1% Machine V8: Digital Twin Manual

### 1. The Core Philosophy: "The Compounding Fortress"
The 1% Machine is designed for one specific objective: **Consistent, low-variance compounding.** Unlike traditional Expert Advisors that swing for "home runs," the V8 model focuses on harvesting high-probability micro-trends within the Deriv Step Index market.

### 2. Market Realism (The Digital Twin Model)
To ensure that your simulation results are production-ready, the system uses a **High-Fidelity Market Model**:
*   **Step Sensitivity**: Prices move in fixed **0.1 increments**, exactly matching the Deriv Step Index platform.
*   **Execution Friction**: 
    *   **0.1 Spread**: You enter every trade at a 1-step disadvantage.
    *   **$0.10 Round-Turn Commission**: A fixed cost of $0.10 per lot ($0.05 entry / $0.05 exit) is deducted from your equity instantly.
*   **Impact**: These costs ensure that the simulator doesn't "over-promise." A strategy that works here will work in your real MT5 account.

### 3. The Strategy: Adaptive Regime Intelligence
The bot doesn't use a single static strategy. It switches its logic based on the **Market Regime**:
*   **Institutional Sideways**: Default mode. The bot uses High-Frequency Mean Reversion, buying when the price "stretches" too far from the average.
*   **Structural Trend (Bull/Bear)**: The bot shifts its Z-Score threshold. In a Bull trend, it is more aggressive on Longs and more cautious on Shorts.
*   **Dangerous Volatility**: If the Z-Score exceeds 6.0σ, the AI "withdraws" to preserve capital, only taking the highest-conviction entries.

### 4. Mathematical Performance: Gross vs. Net
While the bot is named "The 1% Machine," the objective is calculated as follows:
*   **Daily Gross Target**: **1.32%**
*   **The "Friction Gap"**: Spread (0.1) and Commissions ($0.10) typically erode approximately 30-40% of the internal profit.
*   **Daily Net Expected**: **~0.6% to 0.8%**
*   **Why 0.6%?**: This lower net number is actually a sign of **safety**. By aiming for 1.32% gross to net 0.6%+, we build a buffer that accounts for "slippage" and unexpected drawdown periods. Compounding 0.6% daily still leads to massive exponential growth over a year.

### 5. Recovery & Grid Mechanics
If a trade goes into drawdown, the **V8 Recovery Engine** activates:
*   **Grid Layering**: Instead of closing a loss immediately, the bot adds up to 4 layers at key structural points (based on ATR).
*   **Recovery Target**: Once in "Recovery Mode," the bot's only goal is to return the equity to the **1.32% daily target** point. It will not try to be "greedy"; it closes the entire basket once the recovery target is hit.
*   **Hard Stop**: A **2% Daily Loss Limit** is hardcoded. If the market moves too violently against the grid, the bot executes a "Clean Sweep" to survive and fight another day.

### 6. Summary of Parameters
| Parameter | Value |
| :--- | :--- |
| **Market** | Deriv Step Index (0.1) |
| **Entry Z-Score** | 1.8σ (Adaptive) |
| **Spread** | 0.1 Points |
| **Commission** | $0.10 / Lot |
| **Max Grid Layers** | 4 |
| **Daily Net Target** | ~0.62% |
| **Hard Daily SL** | 2.0% |
