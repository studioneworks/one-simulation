@echo off
rem One Simulation 언리얼 플러그인 빌드(윈도우). 이 파일을 더블클릭하거나 명령 프롬프트에서 실행.
rem 결과: 이 폴더 아래 Build\OneSimulation  → 언리얼 프로젝트의 Plugins 폴더에 통째로 복사.
chcp 65001 >nul
setlocal
set "UE=%UE_ROOT%"
if "%UE%"=="" set "UE=C:\Program Files\Epic Games\UE_5.9"
if not exist "%UE%\Engine\Build\BatchFiles\RunUAT.bat" (
  echo [오류] 언리얼 5.9를 찾지 못했습니다: %UE%
  echo 다른 곳에 설치했다면 UE_ROOT 환경 변수를 설치 폴더로 지정한 뒤 다시 실행하세요.
  pause
  exit /b 1
)
set "HERE=%~dp0"
call "%UE%\Engine\Build\BatchFiles\RunUAT.bat" BuildPlugin -Plugin="%HERE%OneSimulation\OneSimulation.uplugin" -Package="%HERE%Build\OneSimulation" -TargetPlatforms=Win64 > "%HERE%build-log.txt" 2>&1
if errorlevel 1 (
  echo [실패] 빌드 로그: %HERE%build-log.txt
  pause
  exit /b 1
)
echo [성공] %HERE%Build\OneSimulation 폴더를 언리얼 프로젝트의 Plugins 폴더에 복사하세요.
pause
