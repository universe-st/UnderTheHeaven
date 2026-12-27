import Phaser from 'phaser';
import { VoiceManager } from '../utils/VoiceManager';
import { UIFactory } from '../utils/UIFactory';
import { FONT_FAMILY, CANVAS_WIDTH, CANVAS_HEIGHT } from '../constants/Layout';
import { TRIGRAM_CODES, hexagramImageKey } from '../models/RunState';
import { GAME_EVENTS } from '../models/Events';

export class LoadingScene extends Phaser.Scene {
  private progressBar!: Phaser.GameObjects.Graphics;
  private progressBox!: Phaser.GameObjects.Graphics;
  private loadingText!: Phaser.GameObjects.Text;

  constructor() {
    super({ key: 'LoadingScene' });
  }

  preload(): void {
    // All visual elements in this scene are built with Graphics — no external
    // assets needed. Game assets are loaded manually in create() so the
    // progress bar reflects real loading progress.
  }

  create(): void {
    const width = Number(this.scale.width) || Number(this.game.config.width) || CANVAS_WIDTH;
    const height = Number(this.scale.height) || Number(this.game.config.height) || CANVAS_HEIGHT;
    const cx = width / 2;

    this.cameras.main.fadeIn(500);

    UIFactory.darkBgWithCenteredLines(this, width, height);

    const barW = 480;
    const barH = 24;
    const barX = cx - barW / 2;
    const barY = height * 0.60;

    this.progressBox = this.add.graphics();
    this.progressBox.fillStyle(0x2a1a0f, 0.8);
    this.progressBox.fillRoundedRect(barX, barY, barW, barH, 5);
    this.progressBox.lineStyle(1.5, 0xc8a050, 0.5);
    this.progressBox.strokeRoundedRect(barX, barY, barW, barH, 5);

    this.progressBar = this.add.graphics();

    this.loadingText = this.add.text(cx, barY + barH + 22, '加载中... 0%', {
      fontSize: '26px',
      fontFamily: FONT_FAMILY,
      fontStyle: 'bold',
      color: '#ffdf90',
      stroke: '#1a0800',
      strokeThickness: 2,
    }).setOrigin(0.5);

    this.load.on('progress', (value: number) => {
      this.progressBar.clear();
      const fillW = (barW - 4) * value;
      if (fillW > 0) {
        this.progressBar.fillStyle(0xd4a843, 0.85);
        this.progressBar.fillRoundedRect(barX + 2, barY + 2, fillW, barH - 4, 3);
      }
      this.loadingText.setText(`加载中... ${Math.floor(value * 100)}%`);
    });

    this.load.on('complete', () => {
      this.loadingText.setText('加载完成');
      this.time.delayedCall(400, () => {
        this.cameras.main.fadeOut(400, 0, 0, 0);
        this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
          this.scene.start('MenuScene');
        });
      });
    });

    this.loadAssets();
    this.load.start();

    void this.loadFontWithRetry('LXGWWenKai', 72, 3).catch(() => {
      // font loading is best-effort; proceed with fallback fonts
    }).then(() => {
      this.add.text(cx, height * 0.38, '天 下 牌', {
        fontSize: '90px',
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: '#ffdf90',
        stroke: '#3a2010',
        strokeThickness: 5,
      }).setOrigin(0.5);

      this.add.text(cx, height * 0.38 + 58, '一 局 定 天 下', {
        fontSize: '32px',
        fontFamily: FONT_FAMILY,
        fontStyle: 'bold',
        color: '#e8b858',
        stroke: '#1a0800',
        strokeThickness: 3,
      }).setOrigin(0.5);
    });
  }

  private loadAssets(): void {
    this.load.audio('bgm_menu', 'bgm_menu_44100.mp3');
    this.load.audio('bgm_battle_1', '普通战斗背景1_44100.mp3');
    this.load.audio('bgm_battle_2', '普通战斗背景2_44100.mp3');
    this.load.audio('bgm_battle_3', '普通战斗背景3_44100.mp3');
    this.load.audio('bgm_battle_4', '普通战斗背景4_44100.mp3');
    this.load.audio('bgm_battle_5', '九鼎镇山河_44100.mp3');
    this.load.audio('bgm_battle_6', '群英赴山河_44100.mp3');
    this.load.audio('bgm_hall_of_fame', '群英同堂_44100.mp3');
    this.load.audio('victory_jingle', '旌旗归_44100.mp3');
    this.load.audio('bgm_failure', 'bgm_failure_44100.mp3');
    this.load.audio('sfx_hurt', 'sfx_hurt.mp3');
    this.load.audio('sfx_play_card', 'sfx_play_card.mp3');
    this.load.audio('sfx_button', 'sfx_button.mp3');
    this.load.audio('sfx_gong', 'sfx_gong.mp3');
    this.load.audio('sfx_bomb', 'sfx_bomb.mp3');
    this.load.audio('sfx_card_reveal', 'sfx_card_reveal.mp3');
    this.load.audio('sfx_skill_trigger', 'sfx_skill_trigger.mp3');
    this.load.audio('sfx_heal', 'sfx_heal.mp3');
    this.load.audio('sfx_glass_break', 'sfx_glass_break.mp3');
    this.load.audio('sfx_seal_trigger', 'sfx_seal_trigger.mp3');
    this.load.image('game_background', 'background_under_the_heaven.jpg');
    this.load.image('battle_bg', 'battle_bg.png');
    this.load.image('card_back', 'card_back.png');
    this.load.image('card_pattern_dragon', 'card_pattern_dragon.png');
    this.load.image('card_pattern_tiger', 'card_pattern_tiger.png');

    // 四象印（青龙/白虎/朱雀/玄武）
    this.load.image('seal_qinglong', 'seal_qinglong.png');
    this.load.image('seal_baihu', 'seal_baihu.png');
    this.load.image('seal_zhuque', 'seal_zhuque.png');
    this.load.image('seal_xuanwu', 'seal_xuanwu.png');

    // 六十四卦卦象图（程序化生成，见 scripts/generate_hexagrams.py）
    for (const upper of Object.keys(TRIGRAM_CODES) as (keyof typeof TRIGRAM_CODES)[]) {
      for (const lower of Object.keys(TRIGRAM_CODES) as (keyof typeof TRIGRAM_CODES)[]) {
        const key = hexagramImageKey(upper, lower);
        this.load.image(key, `${key}.png`);
      }
    }

    // 地图事件背景插画（public/events/event_bg_<id>.jpg）
    for (const ev of GAME_EVENTS) {
      this.load.image(`event_bg_${ev.id}`, `events/event_bg_${ev.id}.jpg`);
    }

    // 地图节点图标（古风水墨风格）
    this.load.image('node_normal', 'nodes/node_normal.png');
    // 地图专用：墨色普通节点图标在深色节点圆底上几乎不可见，使用暖金版（教程浅纸底仍用原图）
    this.load.image('node_normal_gold', 'nodes/node_normal_gold.png');
    this.load.image('node_rest', 'nodes/node_rest.png');
    this.load.image('node_elite', 'nodes/node_elite.png');
    this.load.image('node_boss', 'nodes/node_boss.png');
    this.load.image('node_shop', 'nodes/node_shop.png');
    this.load.image('node_event', 'nodes/node_event.png');
    this.load.image('node_tongbao', 'nodes/node_tongbao.png');

    // 名人堂图标（古风水墨风格）
    this.load.image('icon_hall_of_fame', 'icons/icon_hall_of_fame.png');
    this.load.image('icon_hall_of_fame_close', 'icons/icon_hall_of_fame_close.png');

    // 角色头像图片
    this.load.image('char_zhugeliang', 'char_zhugeliang.png');
    this.load.image('char_hanxin', 'char_hanxin.png');
    this.load.image('char_liubowen', 'char_liubowen.png');
    this.load.image('char_lishizhen', 'char_lishizhen.png');
    this.load.image('char_wentianxiang', 'char_wentianxiang.png');
    this.load.image('char_niugao', 'char_niugao.png');
    this.load.image('char_luocheng', 'char_luocheng.png');
    this.load.image('char_xuewanche', 'char_xuewanche.png');
    this.load.image('char_gaoshun', 'char_gaoshun.png');
    this.load.image('char_zhangfei', 'char_zhangfei.png');
    this.load.image('char_zhanghan', 'char_zhanghan.png');
    this.load.image('char_bianque', 'char_bianque.png');
    this.load.image('char_zuchongzhi', 'char_zuchongzhi.png');
    this.load.image('char_libai', 'char_libai.png');
    this.load.image('char_guanyu', 'char_guanyu.png');
    this.load.image('char_lanyu', 'char_lanyu.png');
    this.load.image('char_zhaogao', 'char_zhaogao.png');
    this.load.image('char_zhangjuzheng', 'char_zhangjuzheng.png');
    this.load.image('char_zhouchu', 'char_zhouchu.png');
    this.load.image('char_baozheng', 'char_baozheng.png');
    this.load.image('char_lvbuwei', 'char_lvbuwei.png');
    this.load.image('char_huamulan', 'char_huamulan.png');
    this.load.image('char_shangguanwaner', 'char_shangguanwaner.png');
    this.load.image('char_liqingzhao', 'char_liqingzhao.png');
    this.load.image('char_qijiguang', 'char_qijiguang.png');
    this.load.image('char_zhuangzhou', 'char_zhuangzhou.png');
    this.load.image('char_weizheng', 'char_weizheng.png');
    this.load.image('char_zhangliang', 'char_zhangliang.png');
    this.load.image('char_xiangyu', 'char_xiangyu.png');
    this.load.image('char_jiangshang', 'char_jiangshang.png');
    this.load.image('char_sunbin', 'char_sunbin.png');
    this.load.image('char_suqin', 'char_suqin.png');
    this.load.image('char_jingke', 'char_jingke.png');
    this.load.image('char_yiyin', 'char_yiyin.png');
    this.load.image('char_hairui', 'char_hairui.png');
    this.load.image('char_chengyaojin', 'char_chengyaojin.png');
    this.load.image('char_hanshizhong', 'char_hanshizhong.png');
    this.load.image('char_zhougongdan', 'char_zhougongdan.png');
    this.load.image('char_tianwen', 'char_tianwen.png');
    this.load.image('char_zhouyu', 'char_zhouyu.png');
    this.load.image('char_dongfangshuo', 'char_dongfangshuo.png');
    this.load.image('char_mengke', 'char_mengke.png');
    this.load.image('char_diqing', 'char_diqing.png');
    this.load.image('char_xuda', 'char_xuda.png');
    this.load.image('char_sunwu', 'char_sunwu.png');
    this.load.image('char_xiangao', 'char_xiangao.png');
    this.load.image('char_tangyin', 'char_tangyin.png');
    this.load.image('char_yansong', 'char_yansong.png');
    this.load.image('char_luyu', 'char_luyu.png');
    this.load.image('char_huoqubing', 'char_huoqubing.png');
    this.load.image('char_yuchigong', 'char_yuchigong.png');
    this.load.image('char_lili', 'char_lili.png');

    // 敌人头像图片
    this.load.image('char_huangjinjun', 'char_huangjinjun.png');
    this.load.image('char_nanmanjun', 'char_nanmanjun.png');
    this.load.image('char_qiangdao', 'char_qiangdao.png');
    this.load.image('char_shizu', 'char_shizu.png');
    this.load.image('char_banner_army', 'char_banner_army.png');
    this.load.image('char_mongol_army', 'char_mongol_army.png');
    this.load.image('char_xiliang_army', 'char_xiliang_army.png');
    this.load.image('char_xiongnu_army', 'char_xiongnu_army.png');
    this.load.image('char_wokou', 'char_wokou.png');
    this.load.image('char_qidan', 'char_qidan.png');
    this.load.image('char_qingzhou', 'char_qingzhou.png');

    for (const voiceKey of VoiceManager.voiceKeys) {
      this.load.audio(voiceKey, `voice/${voiceKey}.mp3`);
    }

    for (const enemyKey of VoiceManager.enemyVoiceKeys) {
      this.load.audio(enemyKey, `voice/${enemyKey}.mp3`);
    }
  }

  private async loadFontWithRetry(fontFamily: string, size: number, maxRetries: number): Promise<boolean> {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        await document.fonts.load(`${size}px "${fontFamily}"`);
        if (document.fonts.check(`${size}px "${fontFamily}"`)) {
          return true;
        }
      } catch {
        // Fall through to next approach
      }

      try {
        await new Promise(resolve => setTimeout(resolve, 500 * attempt));
        if (document.fonts.check(`${size}px "${fontFamily}"`)) {
          return true;
        }
      } catch {
        // continue
      }
    }
    return false;
  }
}
