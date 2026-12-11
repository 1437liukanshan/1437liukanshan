# 资源来源与许可说明

本目录中的刘看山角色、动画 GIF、三视图、门模型和看山参考素材，来自本项目制作过程中使用的看山形象素材与自建 3D 资产，供本次团队内部 Demo 交接使用。

## 角色与贴图

- `assets/pet/*.gif`
- `assets/pet/*.png`
- `assets/pet/placeholder/*.svg`

来源：项目内现有的刘看山动态 GIF、三视图和表情变体。原始素材的公开再许可条款未在工程中提供；在公开分发、商业使用或对外发布前，应由项目负责人确认知乎/看山素材的使用许可。

## 3D 模型

- `assets/pet/pet_mood.glb`
- `assets/pet/liukanshan_retry.glb`
- `assets/door/door_final_colored.glb`

来源：本项目制作/整理的角色与门模型。`pet_mood.glb` 约 42.5 MB，包含一个 Armature、24 个关节、三个 SkinnedMesh（normal / happy / annoyed），是当前 3D 桌宠的主要运行资源。

## 第三方代码

- Electron：MIT，见 `node_modules/electron` 的许可证；交接包不包含 `node_modules`。
- Three.js：MIT，位于 `src/renderer/door/vendor/three.module.js`。
- GLTFLoader：Three.js examples，MIT，位于 `src/renderer/door/vendor/GLTFLoader.js`。

## 说明

本文件不是法律意见，也不授予额外许可。仓库若公开，请先确认角色 IP 和原始 GIF 的授权范围。
