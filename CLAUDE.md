# 노르빅 섬 (Nordvik Island) — 작업 규칙

모바일(가로 화면) 3D 생존·낚시 샌드박스. 롱빈터와 비슷한 시스템을 쓰되 이름·지도·레벨·캐릭터 모습·그림은 모두 새로 만든다.
설계는 `docs/DESIGN.md`, 실행 방법은 `README.md`.

## 사용자와 일하는 방식 (반드시 지킬 것)

- 보고는 **한국어**로. 긴 작업 중에는 짧게 진행 상황을 알린다.
- **작업하기 전에 무엇을 할지 먼저 말하고 허락을 받는다.** 모르겠으면 추측하지 말고 묻는다.
- 사용자가 "작업은 바로 하지 말고"라고 하면 제안 목록만 드리고 손대지 않는다.
- **Higgsfield(유료 생성)는 사용자 동의 후에만** 쓴다. 필요하면 그 작업은 미뤄 두고, 나머지를 끝낸 뒤 묻는다.
- **PC 버전은 만들지 않는다.** 휴대폰 가로 화면만 지원한다 (확인 기준 화면 844×390).
- 롱빈터의 지도·이름·레벨·캐릭터 모습은 따라 하지 않는다. 시스템(메커니즘)만 참고한다.
- 보류 중: 총기 밸런스, 튜토리얼, 출시 준비. 사용자가 다시 말하기 전에는 손대지 않는다.
- 동굴에는 동물을 두지 않는다. 비니는 게임 밖 상점 꾸미기 아이템이고, 능력 모자는 쓰면 보인다.
- 사용자의 개인 정보(이메일 등)는 외부 서비스에 보내지 않는다.

## Git

- 작업 브랜치: `ccr-9bc9a1ab-ye0s5t`. 다른 브랜치에는 푸시하지 않는다.
- PR은 사용자가 요청할 때만 만든다. GitHub Pages는 닫힌 채로 둔다.
- 커밋 메시지나 저장소 파일에 모델 이름을 넣지 않는다.

## 구조

- `src/shared/` — 클라이언트와 서버가 함께 쓰는 시뮬레이션 (`sim/`, `data/`, `world/`).
- `src/client/` — Three.js 클라이언트. 3D는 `three/` (world3d, rig, chibi, wear 등), 화면 UI는 `ui/` (hud, panels, customize, storeui, title).
- `server/` — 멀티플레이 웹소켓 서버. `tools/` — 맵 굽기, 모델·아이콘 처리, 미리보기 페이지(`tools/preview/*.html`).
- 디버그 훅: 브라우저에서 `window.__nordvik = { state, ctx, world, ITEMS, sounds }`.

## 확인 절차

```bash
npx tsc --noEmit      # 타입 검사
npx vitest run        # 테스트
npm run build         # bakemap → tsc → vite (dist/)
npm run dev           # 개발 서버 :5173
```

- 화면이 바뀌는 작업은 Playwright(이미 설치된 Chromium)로 844×390에서 직접 찍어 확인하고, 콘솔 오류가 없는지 본다.
- 테스트를 끄거나 건너뛰어서 통과시키지 않는다.

## 플레이 테스트 페이지 배포 (claude.ai 아티팩트)

- 비공개 아티팩트: https://claude.ai/artifact/Qg44NULfgB2YYN4g3M1Q1j (db, user 기능 사용 중 — 다시 올릴 때 capabilities는 생략해 그대로 유지).
- 아티팩트는 .glb/.bin을 올릴 수 없다. 그래서
  - 모델은 `{"data": base64}` 형태의 `.json`으로 바꾸고, 매니페스트의 파일 이름도 .json으로 쓴다.
  - 맵은 gzip된 .bin을 base64로 감싸 `assets/map/<버전>.json`으로 올린다. `mapload.ts`가 .bin → .json 순으로 찾으므로 .bin 404는 정상이다.
- 옷장 모델(`wear_*`)은 수백 개라 목록 순서대로 몇 개씩 한 파일에 묶어 올린다(`{"<모델 이름>": base64, …}`, 매니페스트의 `file`이 그 묶음을 가리킨다).
- 페이지 구성: `play.html` + `game/` (index.html, assets). 새 세션에서는 아티팩트를 먼저 `read`해서 받아 온다.
- 올리기 전에 `list`(scope: files)로 현재 파일을 확인한 뒤 바뀐 파일만 보내고, 지워진 빌드 파일은 null로 뺀다.
