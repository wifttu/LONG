# 노르빅 섬 (Nordvik Island)

롱빈터(Longvinter)의 시스템을 그대로 옮긴 모바일 오픈월드 생존·PvP 샌드박스 게임입니다.
이름·지명·NPC·그림은 모두 새로 만들었고, 캐릭터 이미지 56종은 Higgsfield로 생성했습니다.
전체 설계와 원작 대응표는 [docs/DESIGN.md](docs/DESIGN.md)에 있습니다.

## 바로 해보기

```bash
npm install
npm run dev          # http://localhost:5173 (같은 와이파이의 휴대폰: http://<PC IP>:5173)
```

타이틀에서 **새 섬에서 시작**을 누르면 브라우저 안에서 월드 전체가 돌아갑니다(봇 연구원 포함, 자동 저장).

## 멀티플레이 서버

```bash
npm run build        # 웹 클라이언트를 dist/에 빌드
npm run server       # http + websocket :8787
```

휴대폰에서 `http://<서버 IP>:8787`을 열고 **서버 접속**을 누르면 됩니다. 서버가 게임 화면도 같이 제공합니다.

- 설정: `server/Game.ini.example`을 `server/Game.ini`로 복사해 수정 (원작 Game.ini 키 사용: `PVP`, `TentDecay`, `MaxTents`, `ChestRespawnTime`, `CoopPlay`, `Password` 등)
- 저장: `server/data/world.json` (1분마다, 종료 시 저장. `SaveBackups=true`면 하루 1개 백업)
- 상태 확인: `http://<서버>:8787/status`
- 환경 변수: `PORT`, `CONFIG`, `DATA_DIR`

## 앱으로 만들기 (Android / iOS)

`capacitor.config.json`이 들어 있습니다. Android Studio·Xcode가 있는 PC에서:

```bash
npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios
npm run build
npx cap add android && npx cap sync && npx cap open android
npx cap add ios && npx cap sync && npx cap open ios
```

## 조작

| 휴대폰 | 키보드·마우스 |
| - | - |
| 왼쪽 화면 드래그: 이동 (끝까지 밀면 달리기) | WASD / 방향키, Shift 달리기 |
| 오른쪽 화면 드래그: 조준·공격, 짧게 누르기: 한 번 공격 | 마우스 조준, 클릭 공격 |
| 주황 버튼: 상호작용 (상점·상자·낚시·요리·채집…) | E |
| 🎒 가방 · 🗺️ 지도 · 💬 채팅 · 😀 감정 · 🦌 탈것 · 🛶 보트 · 🏃 달리기 고정 | Tab · M · Enter · Q(탈것) · R(회전) · Space(릴) · 1~6(빠른 사용) |

## 개발

```bash
npm test                              # 시뮬레이션 테스트 (vitest)
npm run typecheck
node tests/server-smoke.mjs ws://127.0.0.1:8787   # 서버를 띄운 뒤 멀티플레이 점검
```

구조

- `src/shared/` 게임 규칙 전체(데이터, 월드 생성, 시뮬레이션). 브라우저와 서버가 같은 코드를 씁니다.
- `src/client/` Phaser 렌더러, 모바일 UI(DOM), 연결(로컬/웹소켓)
- `server/` Node 웹소켓 권위 서버
- `public/assets/chars/` Higgsfield로 만든 캐릭터 스프라이트 (`tools/slice_sheet.py`, `tools/dump_blobs.py`로 시트에서 잘라냄)
