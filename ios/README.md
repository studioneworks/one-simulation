# 루미음 Simulation 아이패드 앱 (임시)

웹앱을 그대로 담은 네이티브 껍데기입니다. 앱 안에 웹 파일이 들어 있어 인터넷 없이 켜지고, 브라우저가 못 하는 일만 네이티브가 맡습니다.

- 프로젝트 파일(.onesim)·장비 목록 CSV 저장: "파일에 저장" 화면(iCloud Drive, 내 iPad, USB 저장 장치)
- 인쇄 / PDF 저장: iPadOS 인쇄 화면
- 파일 앱·AirDrop에서 .onesim 을 누르면 이 앱으로 열림
- 카메라를 프로젝터 입력으로 사용, 켜 둔 동안 화면 자동 꺼짐 방지
- NDI 수신(실험적): 같은 네트워크의 Mac이 보내는 영상을 프로젝터 입력으로 받기

들어 있지 않은 것: NDI 송출, Syphon(같은 Mac 안에서만 됨), 화면 캡처 입력, 외부 디스플레이 전용 출력(케이블·AirPlay 로 연결하면 iPadOS 가 화면을 그대로 미러링합니다), 앱 내 업데이트. 프로젝트는 맥 앱처럼 폴더에 저장되지 않고 앱 안 저장소에 자동 저장되므로, 옮기거나 백업하려면 "파일 저장"으로 내보내세요. 앱을 지우면 앱 안 프로젝트도 지워집니다.

## 아이패드가 시뮬레이션을 맡게 하기 (Mac은 애프터 이펙트만)

Mac에서 루미음 Simulation 을 켜 두면 씬 재생·입력 영상을 그리느라 애프터 이펙트와 GPU·CPU를 나눠 씁니다.
아이패드가 그림을 그리고 Mac은 영상만 NDI 로 보내면 Mac 쪽 부담은 NDI 송출(압축)만 남습니다.

1. Mac에 NDI Tools 를 설치합니다(무료, NDI for Adobe CC 포함).
2. 애프터 이펙트: 환경 설정 → 비디오 미리 보기 → "Mercury Transmit 활성화" → NDI Output 을 켭니다. 재생·스크럽하는 화면이 NDI 로 나갑니다.
3. 프로젝트 파일(.onesim)을 아이패드로 옮깁니다(AirDrop, 또는 Mac 앱의 프로젝트 폴더를 iCloud Drive 에 두고 파일 앱에서 열기).
4. 아이패드 앱에서 프로젝트를 열고 프로젝터의 입력 영상 → "+ NDI 소스…" 에서 Mac 을 고릅니다. 처음 한 번은 로컬 네트워크 허용을 묻습니다.
5. 아이패드와 Mac 이 같은 네트워크에 있어야 합니다. 와이파이는 끊기거나 늦을 수 있어, 가능하면 Mac 과 아이패드를 유선(USB-C 랜 어댑터)이나 같은 공유기 5GHz 에 둡니다.
6. 화질 칩(화면 아래 "화질")과 입력 화질(720p~4K, 직접 입력)은 아이패드에서 따로 고릅니다. 자동으로 낮추지 않습니다.

NDI 는 빌드 때 NDI SDK for Apple(무료)을 받아 앱에 넣습니다(`ios.yml`). Xcode 로 직접 빌드할 때 NDI 를 넣으려면 SDK 를 설치하고
터미널에서 `ln -s "/Library/NDI SDK for Apple" ~/NDISDK` 로 공백 없는 경로를 만든 뒤(Xcode 검색 경로는 공백에서 끊깁니다)
Build Settings 의 `NDI_SDK_DIR` 에 `$(HOME)/NDISDK`, `NDI_LDFLAGS` 에 `-lndi_ios -lc++ -framework Accelerate -framework VideoToolbox -framework CoreMedia -framework CoreVideo -framework AudioToolbox` 를 넣습니다. 비워 두면 NDI 없이 빌드됩니다.

## 아이패드에 설치하기

App Store 에 올린 앱이 아니라서 본인 Apple 계정으로 서명해 넣어야 합니다. 무료 Apple 계정이면 7일마다 다시 설치(서명)해야 하고, 유료 개발자 계정(연 129,000원)이면 1년 동안 유지됩니다.

### 방법 A: 맥 + Xcode

1. 맥에 Xcode(15 이상)를 설치합니다.
2. 저장소를 받은 뒤 터미널에서 웹 파일을 만듭니다. (Node.js 22 필요)
   ```
   npm ci
   npm run build:ios
   ```
   `ios/web/` 폴더가 생깁니다. 이 폴더가 없으면 Xcode 빌드가 실패합니다.
3. `ios/OneSimulation.xcodeproj` 를 엽니다.
4. 왼쪽 맨 위 프로젝트 → TARGETS 의 OneSimulation → Signing & Capabilities 에서 Team 에 본인 Apple 계정을 고릅니다. "Bundle Identifier 를 쓸 수 없다"고 나오면 끝에 아무 글자나 덧붙여 바꿉니다.
5. 아이패드를 케이블로 연결하고, 아이패드의 설정 → 개인정보 보호 및 보안 → 개발자 모드를 켭니다(재시동됨).
6. Xcode 위쪽 기기 목록에서 아이패드를 고르고 ▶ 를 누릅니다.
7. 처음 한 번은 아이패드의 설정 → 일반 → VPN 및 기기 관리에서 본인 계정을 "신뢰"해야 앱이 열립니다.

### 방법 B: Xcode 없이 (.ipa + Sideloadly)

1. GitHub 저장소의 Actions → "Build iPad app" 의 최근 실행 → Artifacts 에서 `One-Simulation-iPad` 를 받아 압축을 풉니다(`One-Simulation-iPad-unsigned.ipa`). 새 버전이 main 에 합쳐지면 Releases 에도 올라갑니다. Artifacts 는 7일 뒤 지워지고, 웹 코드만 바꾼 PR 에서는 자동으로 빌드하지 않으니 필요하면 "Run workflow" 로 직접 실행하세요.
2. 맥이나 윈도우 PC 에 Sideloadly 를 설치하고, 아이패드를 케이블로 연결합니다.
3. .ipa 를 Sideloadly 에 끌어다 놓고 Apple 계정을 입력한 뒤 Start 를 누릅니다.
4. 방법 A 의 5번(개발자 모드)과 7번(신뢰)을 똑같이 합니다.

## 구조

- `OneSimulation/OneSimulationApp.swift`: 앱 진입점, 파일 열기 요청 전달
- `OneSimulation/WebViewController.swift`: 웹뷰와 네이티브 다리(저장·인쇄·파일 열기·카메라 권한)
- `OneSimulation/BundleSchemeHandler.swift`: 번들의 `web/` 을 `onesim://app/` 로 내주는 핸들러, `__native/ndi/*` 는 NDI 로
- `OneSimulation/NDIBridge.m`: NDI 수신(맥 앱 `src-tauri/src/ndi.rs` 와 같은 프레임 형식). 웹 쪽은 `src/nativeVideo.js`
- `web/`: `npm run build:ios` 결과물(저장소에는 올리지 않음)

웹 쪽 연결점은 `src/ui/dom.js` 의 `download()` / `IOS_APP`, `src/main.js` 의 `window.__onesimOpenText` 입니다.

웹앱 버전을 올릴 때는 `OneSimulation.xcodeproj` 의 `MARKETING_VERSION` 도 같이 올립니다.
