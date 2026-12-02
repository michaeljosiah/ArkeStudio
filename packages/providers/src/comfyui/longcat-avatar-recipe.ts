import type { ManifestModel } from "@arke-studio/contracts";
import type { ComfyUiRecipe, RecipeCheckpoint } from "./recipes.js";

const quant = "https://huggingface.co/PedroMarinhoDev/LongCat-Video-Avatar-1.6-ComfyUI/resolve/229fc63c857ab7c2a0cac1e20e25b5b3b356d57b";
const comfy = "https://huggingface.co/Comfy-Org/LongCat-Video-Avatar/resolve/440839e15db90ec3ccd2dab1a5ac5e5252adec6e";
const model = "longcat_video_avatar_1.6_w4a8.safetensors";
const dmd = "longcat_video_avatar_1.6_dmd_lora_bf16.safetensors";
const opsd = "longcat_video_avatar_1.6_opsd_lora_bf16.safetensors";
const whisper = "whisper_large_v3_encoder_fp16.safetensors";
const text = "umt5_xxl_int8_convrot.safetensors";
const vae = "wan_2.1_vae.safetensors";

function weight(folder: string, name: string, bytes: number, sha256: string, source: string): RecipeCheckpoint {
  return { file: `${folder}/${name}`, url: `${source}/${name}`, sizeMb: Math.ceil(bytes / 1_000_000), sha256 };
}
const checkpoints = [
  weight("diffusion_models", model, 9478132896, "933ec0f945b5c34f2f7cb83ca85302f57167ee0786fc165b9b4d408b5159ecd7", `${quant}/diffusion_models/longcat-video-avatar`),
  weight("loras", dmd, 1664211200, "295c99b412951e159ea3e301186d90be3c2d373118cbff204b8e0ee052d29433", `${quant}/loras/longcat-video-avatar`),
  weight("loras", opsd, 1664211200, "3841da4f3d5d6b2629e708089407ddcae63f7ab831368364ef37951890f1c607", `${quant}/loras/longcat-video-avatar`),
  weight("audio_encoders", whisper, 1273994472, "819f90cbc19308e228adacd22ef4911814c22b7858c2b6c72b7150cfda26fbdd", `${quant}/audio_encoders`),
  weight("text_encoders", text, 5690749617, "79e9ab4946df522669350682a59efd9d9cf4f5db84b2e6f7e4e56d3647247c57", `${comfy}/text_encoders`),
  weight("vae", vae, 253815318, "2fc39d31359a4b0a64f55876d8ff7fa8d780956ae2cb13463b0223e15148976b", `${comfy}/vae`),
];

export const LONGCAT_AVATAR: ComfyUiRecipe = {
  id: "comfyui-longcat-avatar", displayName: "Local · LongCat Avatar 1.6", capability: "video", recipeVersion: 1,
  engine: { minVersion: "0.44.0", exercisedThroughVersion: "0.44.0" },
  durationFromAudio: true, stage: "Animating portrait",
  params: {
    prompt: { kind: "string", required: true, maxChars: 2000, bind: [["4", "text"]] },
    seed: { kind: "int", min: 0, max: 2 ** 31 - 1, bind: [["10", "seed"]] },
    aspect: { kind: "string-enum", values: ["16:9"], bind: [] },
    portrait: { kind: "string", internal: true, maxChars: 260, bind: [["6", "image"]] },
    recording: { kind: "string", internal: true, maxChars: 260, bind: [["7", "audio"]] },
  },
  referenceImages: [{ param: "portrait", nodes: ["6"], slot: ["10", "start_image"] }],
  referenceAudio: [{ param: "recording", nodes: ["7"], slot: ["9", "audio"], extraSlots: [["10", "audio"]] }],
  graph: {
    "2": { class_type: "LongCatAvatarModelLoader", inputs: { unet_name: model } },
    "3": { class_type: "CLIPLoader", inputs: { clip_name: text, type: "wan", device: "default" } },
    "4": { class_type: "CLIPTextEncode", inputs: { clip: ["3", 0], text: "" } },
    "5": { class_type: "VAELoader", inputs: { vae_name: vae } },
    "6": { class_type: "LoadImage", inputs: { image: "" } },
    "7": { class_type: "LoadAudio", inputs: { audio: "" } },
    "8": { class_type: "AudioEncoderLoader", inputs: { audio_encoder_name: whisper } },
    "9": { class_type: "LongCatAvatarAudioEncode", inputs: { audio_encoder: ["8", 0], audio: ["7", 0] } },
    "10": { class_type: "LongCatAvatarVideo", inputs: { model: ["2", 0], positive: ["4", 0], vae: ["5", 0],
      audio_features: ["9", 0], audio: ["7", 0], start_image: ["6", 0], dmd_lora: dmd, opsd_lora: opsd,
      seed: 42, width: 832, height: 480, max_segments: 0, sampler_name: "euler", mix_steps: 4, mix_alpha: 1,
      ref_img_index: 10, encoder: "h264" } },
    "11": { class_type: "SaveVideo", inputs: { video: ["10", 0], filename_prefix: "arke-longcat-avatar", format: "mp4", "format.codec": "auto" } },
  },
  outputNode: "11", outputPrefix: "arke-longcat-avatar",
  requires: { checkpoints, customNodes: [{
    id: "ArkeLongCatAvatar", pinnedRef: "21d85ec6d2a3e8847081d315f40b9c61417a4051e961cd11660fa7d899ed76eb",
    files: ["__init__.py", "longcat_avatar/__init__.py", "longcat_avatar/distill.py", "longcat_avatar/loader.py",
      "longcat_avatar/model.py", "longcat_avatar/model_base.py", "longcat_avatar/video_io.py", "nodes.py"],
  }] },
  hardware: { minVramMb: 10000, recommendedVramMb: 10240, minMemMb: 30720,
    floorSource: "RTX 3080 10 GiB / 32 GB RAM, W4A8, 832×480 at 25 fps. Arke rendered 4.8 s across two segments in 732 s (9813 MiB peak VRAM, 7 MiB RAM free at minimum). The 10 s and 19.68 s trials peaked at 9826 and 9837 MiB VRAM." },
};

export const LONGCAT_AVATAR_MODEL: ManifestModel = {
  id: LONGCAT_AVATAR.id, displayName: LONGCAT_AVATAR.displayName, provider: "comfyui", capability: "video",
  family: "longcat-avatar", accepts: { referenceImages: 1, referenceAudio: 1, referenceRoles: false, startFrame: false, endFrame: false },
  limits: { durationFromAudio: true, alwaysSound: true, aspects: ["16:9"], resolutions: ["480p"], maxPromptChars: 2000 },
  pricing: { kind: "unmetered", typicalRunSec: 1205 },
  requires: { accelerator: ["cuda"], vramMb: 10000, recommendedVramMb: 10240, memMb: 30720, diskMb: checkpoints.reduce((sum, file) => sum + file.sizeMb, 0) },
};
