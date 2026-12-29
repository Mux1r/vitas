# 交班：Vitas 住院用藥擴充欄位與 Synaphis／Rixvia 串接（2026-12-30）

處理完畢後請刪掉這個交班檔。完整院內 HIS 欄位實測與後端規格見 `his-bridge/HANDOFF.md`，Rixvia 藥典同步與 AI 比對診斷見 `rixvia/HANDOFF.md`。

| Repo | 目前主分支版本 | 串接角色 |
| :--- | :--- | :--- |
| `vitas`（本 repo） | `v1.20.0`（`main`） | 住院用藥顯示、Day N、停藥紀錄、點擊連至 Rixvia／院內藥典詳情 |
| `his-bridge`（Synaphis） | `v1.35.0`（`main`） | 提供 `/api/mo/patient-detail`（用藥擴充欄位）與後續 `/api/mo/drug`、`/api/mo/allergies` |
| `rixvia`（`HMSS`） | `v3.34.0`（`main`） | 院內藥典詳情目標頁（可由藥品碼直開） |

---

## 一、目前 Vitas 用藥同步現況

- `src/types.ts` 的 `Medication` 目前僅有：`id`、`name`、`dose`、`frequency`、`route?`、`startDate`、`endDate?`、`stopReason?`。
- `src/services/hisService.ts` 的 `mergeHisDetailIntoPatient()` 會保留手動用藥，並將 `his-bridge` 回傳的 `detail.medications`（`id` 以 `his-med-` 開頭）直接併入 `patient.medications`。
- 因此只要 `his-bridge` 在 `medications[]` 補上**選填欄位**，Vitas 擴充 `Medication` 型別即可直接吃進來，**完全向後相容既有 Firestore 資料，不需改動 `firestore.rules`**。

---

## 二、建議在 Vitas 擴充的 `Medication` 選填欄位與畫面

```ts
export interface Medication {
  id: string;
  code?: string;       // 院內藥品碼（chg_cod），用於查詢藥典詳情或跳轉 Rixvia
  name: string;
  dose: string;
  frequency: string;
  route?: string;      // 由 his-bridge 改取精確途徑（IVD / IVP / IM / SC / NG / PO）
  orderType?: 'regular' | 'prn' | 'stat' | 'discharge';
  note?: string;       // 醫師醫囑備註（moitm.adv，如稀釋液、滴速、PRN 條件）
  days?: number;       // 開立天數（出院帶藥／短期療程）
  qty?: number;        // 總量
  selfPay?: boolean;   // 是否自費（slf_qty > 0）
  prescriber?: string; // 開單醫師
  startDate: string;
  endDate?: string;    // 已停藥日（exp_dat）；若有值會自動歸入「已停藥」區塊
  stopReason?: string;
}
```

### UI 可配合升級的重點（`src/components/PatientDetails.tsx`）
1. **抗生素／住院用藥天數（Day N）**：依 `startDate` 計算已使用天數（如 `D4`），讓查房一眼看出 IV 抗生素打到第幾天。
2. **醫囑性質與備註**：輕量標示 `PRN` / `STAT` / `自費`，並在有 `note` 時於第二行淡色顯示（取代原本丟失的 `adv` 備註）。
3. **與 Rixvia / 院內藥典連動**：
   - 有 `code` 時，點藥名可展開院內藥典小卡（呼叫 `his-bridge` `/api/mo/drug?code=<code>`：顯示學名、規格、高警訊／孕婦／腎功能調整、服法警語），或提供「在 Rixvia 開啟」按鈕（`https://mux1r.github.io/rixvia/?q=<code>`）。
4. **病患藥物過敏史（`hccalgh`）**：
   - 待 `his-bridge` 補上 `/api/mo/allergies`（或直接併入 `/api/mo/patient-detail` 的 `allergies?: string[]`）後，於病患詳情頂部顯示過敏警訊標籤。

---

## 三、建議施工順序（跨三 repo）

1. **`his-bridge`**：先在 `MoClientCore.cs`（`dspDugList` 與 `dspOrderList`）補上 `code`、`orderType`、`note`、精確 `route`、`days`/`qty`/`selfPay`，並視需要新增 `/api/mo/drug` 與 `/api/mo/allergies`（同步到 `tung-dr-helper`）。
2. **`rixvia`**：先支援網址參數 `?q=<藥品碼>` 自動填入搜尋並直接展開對應藥品詳情（同時一併修復 `rixvia/HANDOFF.md` 列的同步與 AI 比對問題）。
3. **`vitas`**：更新 `src/types.ts`、`src/services/hisService.ts`、`src/components/PatientDetails.tsx` 顯示新增欄位與連動按鈕，跑完型別與既有 `.check.ts` 測試後升版推送。
