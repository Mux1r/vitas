# Vitas（ENT-list）交接：MO23 臨床照片／繪圖整合 ＋ PACS 閱覽器快捷切換

> 搭配 `his-bridge` 新增的 `GET /api/mo/media?chart=` 與 `GET /api/mo/media-file?uno=&w=`（規格見 `his-bridge/HANDOFF.md`）。不需更動 `firestore.rules`（照片清單直接即時向 `his-bridge` 讀取並存於元件 state／`PatientSyncMeta`）。

---

## 1. `src/services/hisService.ts`
- 新增型別 `HisMediaItem`（`recNo`, `vsn`, `category`, `categoryLabel`, `takenAt`, `date`, `uno`, `thumbUrl`, `imageUrl`）。
- 新增：
  - `fetchHisPatientMedia(baseUrl, chartNumber)` → 呼叫 `GET /api/mo/media?chart=`，同時回傳命中的 `nodeUrl`（比照 `fetchHisPacsList` 寫法，讓後續縮圖／原圖打到同一台節點）。
  - `fetchHisMediaBlobUrl(nodeUrl, pathUrl)` → 帶 `X-OR-PIN` header 抓取縮圖或原圖轉 ObjectURL（比照 `fetchHisPacsImageBlobUrl`）。

---

## 2. Vitas 擺放位置（維持 5 分頁不擁擠，已與使用者確認）
1. **病患標題列右側**（`PatientDetails.tsx`，與「過敏 / 問題清單 / 住院紀錄」同列）：
   - 有照片時顯示精簡 **相機圖示 + 張數**（無照片不顯示），在任何分頁都能一鍵點開閱覽器檢視該病患所有手術室／病房／門診／急診照片。
2. **`檢查` 分頁分類列**：
   - 於既有 `全部 / X光 / CT / MRI / 病理 / 其他` 分類列旁，有照片時多顯示 **`照片 (N)`** 篩選鈕，點選後以縮圖格呈現（依日期倒序、顯示來源標籤如「手術室」「病房」「門診繪圖」），點縮圖直接開閱覽器。
3. **（選配加分）`Daily Round` 當日紀錄**：
   - 若該日期剛好有病房／手術室拍照，於當日查房卡顯示精簡縮圖條，方便追蹤 POD1 → POD3 → POD5 傷口演化。

---

## 3. 沿用 `PacsViewerModal.tsx` ＋ 快捷切換按鍵
- **共用 `PacsViewerModal.tsx`**：
  - 擴充支援 `mode: 'pacs' | 'photo'`：照片模式沿用既有捏合縮放、拖曳、旋轉、全螢幕與膠片縮圖列；隱藏 DICOM 專用視窗值（WL/WW），標題改顯示拍攝時間與來源標籤（手術室／病房／門診繪圖／急診）。
- **新增「快捷切換別的照片／檢查」**：
  - 傳入該病患所有可閱覽的 **PACS 檢查清單（有 `an` 的項目）** ＋ **MO23 臨床照片分組（全部／手術室／病房／門診／急診）**。
  - 頂部列新增 **下拉切換膠囊**（顯示目前檢視的檢查或相簿名）＋ **`◀ / ▶` 上一筆／下一筆檢查快捷鈕**，不用關掉視窗就能在 CT、MRI、X光、術中照、病房照之間秒切比對。
  - 支援鍵盤快捷鍵（`←/→` 換張、`[`/`]` 或 `Shift+←/→` 換檢查／相簿、`Esc` 關閉）。

---

## 4. 完成後收尾
- 升版 `package.json`、`package-lock.json`（前 2 處）與 `src/changelog.ts`，通過 `tsc --noEmit` 與 `.check.ts` 後刪除本 `HANDOFF.md`。
