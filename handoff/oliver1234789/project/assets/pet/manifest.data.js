<<<<<<< HEAD
/* 由 scripts/build-manifest-data.js 自动生成，请勿手改。
 * 源文件：assets/pet/manifest.json
 * 生成时间：2026-11-27T15:43:37.754Z
 */
window.__PET_MANIFEST__ = {
  "schema": 1,
  "name": "刘看山",
  "canvas": {
    "width": 320,
    "height": 320
  },
  "anchor": {
    "x": 160,
    "y": 312,
    "comment": "脚底中心在 canvas 内的像素坐标。渲染时会按它把脚底对齐到舞台基线，换素材只要保证脚底落在这个 y 上。"
  },
  "window": {
    "width": 300,
    "height": 400
  },
  "defaultState": "idle",
  "comment": "candidates 按优先级排列：第一项是首选素材（即 src/type/loop），后面是降级链。三视图缺失时先退到带 eyes overlay 的占位图（保证 curious/annoyed 的眨眼、眯眼等表情正确），再退到 greeting.gif / idle.gif。dodge 用正面图 + 横向位移表现「躲开」，不切侧面。transitionMs 是可选的切状态淡入时长，缺省 140ms。display 是 CSS 显示尺寸，canvas 仍是素材原始尺寸。 left 字段现在只作为「这个状态有方向性」的标记：运行时不再加载任何 *_left 素材，朝左一律用 src 那张右向原图 + CSS scaleX(-1) 镜像（清晰度/帧率与右向完全一致）。",
  "states": {
    "idle": {
      "label": "待机",
      "candidates": [
        {
          "src": "idle.gif",
          "type": "gif",
          "loop": true,
          "left": "idle_left.gif"
        },
        {
          "src": "placeholder/front.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": true,
            "blink": true,
            "radius": 7,
            "points": [
              {
                "x": 120,
                "y": 127
              },
              {
                "x": 200,
                "y": 127
              }
            ]
          }
        }
      ],
      "transitionMs": 300,
      "durationMs": 5000,
      "src": "idle.gif",
      "type": "gif",
      "loop": true,
      "fallback": [
        "placeholder/front.svg"
      ]
    },
    "curious": {
      "label": "好奇",
      "candidates": [
        {
          "src": "front_happy.png",
          "type": "png",
          "loop": true,
          "left": "front_happy_left.png"
        },
        {
          "src": "front.png",
          "type": "png",
          "loop": true,
          "left": "front_left.png"
        },
        {
          "src": "placeholder/front.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": true,
            "blink": true,
            "radius": 7,
            "points": [
              {
                "x": 120,
                "y": 127
              },
              {
                "x": 200,
                "y": 127
              }
            ]
          }
        },
        {
          "src": "greeting.gif",
          "type": "gif",
          "loop": false,
          "left": "greeting_left.gif"
        },
        {
          "src": "idle.gif",
          "type": "gif",
          "loop": true,
          "left": "idle_left.gif"
        }
      ],
      "durationMs": 1500,
      "src": "front_happy.png",
      "type": "png",
      "loop": true,
      "fallback": [
        "front.png",
        "placeholder/front.svg",
        "greeting.gif",
        "idle.gif"
      ]
    },
    "annoyed": {
      "label": "生气",
      "candidates": [
        {
          "src": "front_angry.png",
          "type": "png",
          "loop": true,
          "left": "front_angry_left.png"
        },
        {
          "src": "front.png",
          "type": "png",
          "loop": true,
          "left": "front_left.png"
        },
        {
          "src": "placeholder/front.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": true,
            "blink": false,
            "squint": true,
            "radius": 7,
            "points": [
              {
                "x": 120,
                "y": 127
              },
              {
                "x": 200,
                "y": 127
              }
            ]
          }
        },
        {
          "src": "greeting.gif",
          "type": "gif",
          "loop": false,
          "left": "greeting_left.gif"
        },
        {
          "src": "idle.gif",
          "type": "gif",
          "loop": true,
          "left": "idle_left.gif"
        }
      ],
      "durationMs": 2600,
      "src": "front_angry.png",
      "type": "png",
      "loop": true,
      "fallback": [
        "front.png",
        "placeholder/front.svg",
        "greeting.gif",
        "idle.gif"
      ]
    },
    "dodge": {
      "label": "躲开",
      "candidates": [
        {
          "src": "front.png",
          "type": "png",
          "loop": true,
          "left": "front_left.png"
        },
        {
          "src": "placeholder/front.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": true,
            "blink": true,
            "radius": 7,
            "points": [
              {
                "x": 120,
                "y": 127
              },
              {
                "x": 200,
                "y": 127
              }
            ]
          }
        },
        {
          "src": "wander.gif",
          "type": "gif",
          "loop": false,
          "left": "wander_left.gif"
        },
        {
          "src": "idle.gif",
          "type": "gif",
          "loop": true,
          "left": "idle_left.gif"
        }
      ],
      "durationMs": 1800,
      "src": "front.png",
      "type": "png",
      "loop": true,
      "fallback": [
        "placeholder/front.svg",
        "wander.gif",
        "idle.gif"
      ]
    },
    "cold": {
      "label": "冷战",
      "candidates": [
        {
          "src": "back.png",
          "type": "png",
          "loop": true
        },
        {
          "src": "placeholder/back.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": false
          }
        },
        {
          "src": "idle.gif",
          "type": "gif",
          "loop": true,
          "left": "idle_left.gif"
        }
      ],
      "transitionMs": 220,
      "durationMs": 8000,
      "src": "back.png",
      "type": "png",
      "loop": true,
      "fallback": [
        "placeholder/back.svg",
        "idle.gif"
      ]
    },
    "forgive": {
      "label": "和好",
      "candidates": [
        {
          "src": "front.png",
          "type": "png",
          "loop": true,
          "left": "front_left.png"
        },
        {
          "src": "placeholder/front.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": true,
            "blink": true,
            "radius": 7,
            "points": [
              {
                "x": 120,
                "y": 127
              },
              {
                "x": 200,
                "y": 127
              }
            ]
          }
        },
        {
          "src": "greeting.gif",
          "type": "gif",
          "loop": false,
          "left": "greeting_left.gif"
        },
        {
          "src": "idle.gif",
          "type": "gif",
          "loop": true,
          "left": "idle_left.gif"
        }
      ],
      "durationMs": 900,
      "src": "front.png",
      "type": "png",
      "loop": true,
      "fallback": [
        "placeholder/front.svg",
        "greeting.gif",
        "idle.gif"
      ]
    },
    "thinking": {
      "label": "程序猿",
      "candidates": [
        {
          "src": "thinking.gif",
          "type": "gif",
          "loop": false,
          "left": "thinking_left.gif"
        },
        {
          "src": "idle.gif",
          "type": "gif",
          "loop": true,
          "left": "idle_left.gif"
        },
        {
          "src": "placeholder/front.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": true,
            "blink": true,
            "radius": 7,
            "points": [
              {
                "x": 120,
                "y": 127
              },
              {
                "x": 200,
                "y": 127
              }
            ]
          }
        }
      ],
      "durationMs": 6000,
      "src": "thinking.gif",
      "type": "gif",
      "loop": false,
      "fallback": [
        "idle.gif",
        "placeholder/front.svg"
      ]
    },
    "sleepy": {
      "label": "打瞌睡",
      "candidates": [
        {
          "src": "sleepy.gif",
          "type": "gif",
          "loop": true,
          "left": "sleepy_left.gif"
        },
        {
          "src": "idle.gif",
          "type": "gif",
          "loop": true,
          "left": "idle_left.gif"
        },
        {
          "src": "placeholder/front.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": true,
            "blink": false,
            "squint": true,
            "radius": 7,
            "points": [
              {
                "x": 120,
                "y": 127
              },
              {
                "x": 200,
                "y": 127
              }
            ]
          }
        }
      ],
      "durationMs": 5000,
      "src": "sleepy.gif",
      "type": "gif",
      "loop": true,
      "fallback": [
        "idle.gif",
        "placeholder/front.svg"
      ]
    },
    "happy": {
      "label": "颠球",
      "candidates": [
        {
          "src": "happy.gif",
          "type": "gif",
          "loop": false,
          "left": "happy_left.gif"
        },
        {
          "src": "idle.gif",
          "type": "gif",
          "loop": true,
          "left": "idle_left.gif"
        },
        {
          "src": "placeholder/front.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": true,
            "blink": true,
            "radius": 7,
            "points": [
              {
                "x": 120,
                "y": 127
              },
              {
                "x": 200,
                "y": 127
              }
            ]
          }
        }
      ],
      "durationMs": 4000,
      "src": "happy.gif",
      "type": "gif",
      "loop": false,
      "fallback": [
        "idle.gif",
        "placeholder/front.svg"
      ]
    },
    "wander": {
      "label": "惊吓",
      "candidates": [
        {
          "src": "wander.gif",
          "type": "gif",
          "loop": false,
          "left": "wander_left.gif"
        },
        {
          "src": "idle.gif",
          "type": "gif",
          "loop": true,
          "left": "idle_left.gif"
        },
        {
          "src": "placeholder/front.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": true,
            "blink": true,
            "radius": 7,
            "points": [
              {
                "x": 120,
                "y": 127
              },
              {
                "x": 200,
                "y": 127
              }
            ]
          }
        }
      ],
      "durationMs": 3000,
      "src": "wander.gif",
      "type": "gif",
      "loop": false,
      "fallback": [
        "idle.gif",
        "placeholder/front.svg"
      ]
    },
    "greeting": {
      "label": "打招呼",
      "candidates": [
        {
          "src": "greeting.gif",
          "type": "gif",
          "loop": false,
          "left": "greeting_left.gif"
        },
        {
          "src": "placeholder/front.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": true,
            "blink": true,
            "radius": 7,
            "points": [
              {
                "x": 120,
                "y": 127
              },
              {
                "x": 200,
                "y": 127
              }
            ]
          }
        },
        {
          "src": "idle.gif",
          "type": "gif",
          "loop": true,
          "left": "idle_left.gif"
        }
      ],
      "durationMs": 4000,
      "src": "greeting.gif",
      "type": "gif",
      "loop": false,
      "fallback": [
        "placeholder/front.svg",
        "idle.gif"
      ]
    },
    "walk": {
      "label": "走路",
      "candidates": [
        {
          "src": "walk_right.gif",
          "left": "walk_left.gif",
          "type": "gif",
          "loop": true
        },
        {
          "src": "wander.gif",
          "left": "wander_left.gif",
          "type": "gif",
          "loop": true
        },
        {
          "src": "idle.gif",
          "left": "idle_left.gif",
          "type": "gif",
          "loop": true
        },
        {
          "src": "placeholder/front.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": true,
            "blink": true,
            "radius": 7,
            "points": [
              {
                "x": 120,
                "y": 127
              },
              {
                "x": 200,
                "y": 127
              }
            ]
          }
        }
      ],
      "durationMs": 6000,
      "src": "walk_right.gif",
      "type": "gif",
      "loop": true,
      "fallback": [
        "wander.gif",
        "idle.gif",
        "placeholder/front.svg"
      ]
    },
    "enterDoor": {
      "label": "进门",
      "candidates": [
        {
          "src": "back.png",
          "type": "png",
          "loop": true
        },
        {
          "src": "placeholder/back.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": false
          }
        },
        {
          "src": "idle.gif",
          "type": "gif",
          "loop": true,
          "left": "idle_left.gif"
        }
      ],
      "transitionMs": 200,
      "src": "back.png",
      "type": "png",
      "loop": true,
      "fallback": [
        "placeholder/back.svg",
        "idle.gif"
      ]
    }
  },
  "display": {
    "width": 220,
    "height": 220
  }
};
=======
/* 由 scripts/build-manifest-data.js 自动生成，请勿手改。
 * 源文件：assets/pet/manifest.json
 * 生成时间：2026-11-27T15:43:37.754Z
 */
window.__PET_MANIFEST__ = {
  "schema": 1,
  "name": "刘看山",
  "canvas": {
    "width": 320,
    "height": 320
  },
  "anchor": {
    "x": 160,
    "y": 312,
    "comment": "脚底中心在 canvas 内的像素坐标。渲染时会按它把脚底对齐到舞台基线，换素材只要保证脚底落在这个 y 上。"
  },
  "window": {
    "width": 300,
    "height": 400
  },
  "defaultState": "idle",
  "comment": "candidates 按优先级排列：第一项是首选素材（即 src/type/loop），后面是降级链。三视图缺失时先退到带 eyes overlay 的占位图（保证 curious/annoyed 的眨眼、眯眼等表情正确），再退到 greeting.gif / idle.gif。dodge 用正面图 + 横向位移表现「躲开」，不切侧面。transitionMs 是可选的切状态淡入时长，缺省 140ms。display 是 CSS 显示尺寸，canvas 仍是素材原始尺寸。 left 字段现在只作为「这个状态有方向性」的标记：运行时不再加载任何 *_left 素材，朝左一律用 src 那张右向原图 + CSS scaleX(-1) 镜像（清晰度/帧率与右向完全一致）。",
  "states": {
    "idle": {
      "label": "待机",
      "candidates": [
        {
          "src": "idle.gif",
          "type": "gif",
          "loop": true,
          "left": "idle_left.gif"
        },
        {
          "src": "placeholder/front.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": true,
            "blink": true,
            "radius": 7,
            "points": [
              {
                "x": 120,
                "y": 127
              },
              {
                "x": 200,
                "y": 127
              }
            ]
          }
        }
      ],
      "transitionMs": 300,
      "durationMs": 5000,
      "src": "idle.gif",
      "type": "gif",
      "loop": true,
      "fallback": [
        "placeholder/front.svg"
      ]
    },
    "curious": {
      "label": "好奇",
      "candidates": [
        {
          "src": "front_happy.png",
          "type": "png",
          "loop": true,
          "left": "front_happy_left.png"
        },
        {
          "src": "front.png",
          "type": "png",
          "loop": true,
          "left": "front_left.png"
        },
        {
          "src": "placeholder/front.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": true,
            "blink": true,
            "radius": 7,
            "points": [
              {
                "x": 120,
                "y": 127
              },
              {
                "x": 200,
                "y": 127
              }
            ]
          }
        },
        {
          "src": "greeting.gif",
          "type": "gif",
          "loop": false,
          "left": "greeting_left.gif"
        },
        {
          "src": "idle.gif",
          "type": "gif",
          "loop": true,
          "left": "idle_left.gif"
        }
      ],
      "durationMs": 1500,
      "src": "front_happy.png",
      "type": "png",
      "loop": true,
      "fallback": [
        "front.png",
        "placeholder/front.svg",
        "greeting.gif",
        "idle.gif"
      ]
    },
    "annoyed": {
      "label": "生气",
      "candidates": [
        {
          "src": "front_angry.png",
          "type": "png",
          "loop": true,
          "left": "front_angry_left.png"
        },
        {
          "src": "front.png",
          "type": "png",
          "loop": true,
          "left": "front_left.png"
        },
        {
          "src": "placeholder/front.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": true,
            "blink": false,
            "squint": true,
            "radius": 7,
            "points": [
              {
                "x": 120,
                "y": 127
              },
              {
                "x": 200,
                "y": 127
              }
            ]
          }
        },
        {
          "src": "greeting.gif",
          "type": "gif",
          "loop": false,
          "left": "greeting_left.gif"
        },
        {
          "src": "idle.gif",
          "type": "gif",
          "loop": true,
          "left": "idle_left.gif"
        }
      ],
      "durationMs": 2600,
      "src": "front_angry.png",
      "type": "png",
      "loop": true,
      "fallback": [
        "front.png",
        "placeholder/front.svg",
        "greeting.gif",
        "idle.gif"
      ]
    },
    "dodge": {
      "label": "躲开",
      "candidates": [
        {
          "src": "front.png",
          "type": "png",
          "loop": true,
          "left": "front_left.png"
        },
        {
          "src": "placeholder/front.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": true,
            "blink": true,
            "radius": 7,
            "points": [
              {
                "x": 120,
                "y": 127
              },
              {
                "x": 200,
                "y": 127
              }
            ]
          }
        },
        {
          "src": "wander.gif",
          "type": "gif",
          "loop": false,
          "left": "wander_left.gif"
        },
        {
          "src": "idle.gif",
          "type": "gif",
          "loop": true,
          "left": "idle_left.gif"
        }
      ],
      "durationMs": 1800,
      "src": "front.png",
      "type": "png",
      "loop": true,
      "fallback": [
        "placeholder/front.svg",
        "wander.gif",
        "idle.gif"
      ]
    },
    "cold": {
      "label": "冷战",
      "candidates": [
        {
          "src": "back.png",
          "type": "png",
          "loop": true
        },
        {
          "src": "placeholder/back.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": false
          }
        },
        {
          "src": "idle.gif",
          "type": "gif",
          "loop": true,
          "left": "idle_left.gif"
        }
      ],
      "transitionMs": 220,
      "durationMs": 8000,
      "src": "back.png",
      "type": "png",
      "loop": true,
      "fallback": [
        "placeholder/back.svg",
        "idle.gif"
      ]
    },
    "forgive": {
      "label": "和好",
      "candidates": [
        {
          "src": "front.png",
          "type": "png",
          "loop": true,
          "left": "front_left.png"
        },
        {
          "src": "placeholder/front.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": true,
            "blink": true,
            "radius": 7,
            "points": [
              {
                "x": 120,
                "y": 127
              },
              {
                "x": 200,
                "y": 127
              }
            ]
          }
        },
        {
          "src": "greeting.gif",
          "type": "gif",
          "loop": false,
          "left": "greeting_left.gif"
        },
        {
          "src": "idle.gif",
          "type": "gif",
          "loop": true,
          "left": "idle_left.gif"
        }
      ],
      "durationMs": 900,
      "src": "front.png",
      "type": "png",
      "loop": true,
      "fallback": [
        "placeholder/front.svg",
        "greeting.gif",
        "idle.gif"
      ]
    },
    "thinking": {
      "label": "程序猿",
      "candidates": [
        {
          "src": "thinking.gif",
          "type": "gif",
          "loop": false,
          "left": "thinking_left.gif"
        },
        {
          "src": "idle.gif",
          "type": "gif",
          "loop": true,
          "left": "idle_left.gif"
        },
        {
          "src": "placeholder/front.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": true,
            "blink": true,
            "radius": 7,
            "points": [
              {
                "x": 120,
                "y": 127
              },
              {
                "x": 200,
                "y": 127
              }
            ]
          }
        }
      ],
      "durationMs": 6000,
      "src": "thinking.gif",
      "type": "gif",
      "loop": false,
      "fallback": [
        "idle.gif",
        "placeholder/front.svg"
      ]
    },
    "sleepy": {
      "label": "打瞌睡",
      "candidates": [
        {
          "src": "sleepy.gif",
          "type": "gif",
          "loop": true,
          "left": "sleepy_left.gif"
        },
        {
          "src": "idle.gif",
          "type": "gif",
          "loop": true,
          "left": "idle_left.gif"
        },
        {
          "src": "placeholder/front.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": true,
            "blink": false,
            "squint": true,
            "radius": 7,
            "points": [
              {
                "x": 120,
                "y": 127
              },
              {
                "x": 200,
                "y": 127
              }
            ]
          }
        }
      ],
      "durationMs": 5000,
      "src": "sleepy.gif",
      "type": "gif",
      "loop": true,
      "fallback": [
        "idle.gif",
        "placeholder/front.svg"
      ]
    },
    "happy": {
      "label": "颠球",
      "candidates": [
        {
          "src": "happy.gif",
          "type": "gif",
          "loop": false,
          "left": "happy_left.gif"
        },
        {
          "src": "idle.gif",
          "type": "gif",
          "loop": true,
          "left": "idle_left.gif"
        },
        {
          "src": "placeholder/front.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": true,
            "blink": true,
            "radius": 7,
            "points": [
              {
                "x": 120,
                "y": 127
              },
              {
                "x": 200,
                "y": 127
              }
            ]
          }
        }
      ],
      "durationMs": 4000,
      "src": "happy.gif",
      "type": "gif",
      "loop": false,
      "fallback": [
        "idle.gif",
        "placeholder/front.svg"
      ]
    },
    "wander": {
      "label": "惊吓",
      "candidates": [
        {
          "src": "wander.gif",
          "type": "gif",
          "loop": false,
          "left": "wander_left.gif"
        },
        {
          "src": "idle.gif",
          "type": "gif",
          "loop": true,
          "left": "idle_left.gif"
        },
        {
          "src": "placeholder/front.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": true,
            "blink": true,
            "radius": 7,
            "points": [
              {
                "x": 120,
                "y": 127
              },
              {
                "x": 200,
                "y": 127
              }
            ]
          }
        }
      ],
      "durationMs": 3000,
      "src": "wander.gif",
      "type": "gif",
      "loop": false,
      "fallback": [
        "idle.gif",
        "placeholder/front.svg"
      ]
    },
    "greeting": {
      "label": "打招呼",
      "candidates": [
        {
          "src": "greeting.gif",
          "type": "gif",
          "loop": false,
          "left": "greeting_left.gif"
        },
        {
          "src": "placeholder/front.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": true,
            "blink": true,
            "radius": 7,
            "points": [
              {
                "x": 120,
                "y": 127
              },
              {
                "x": 200,
                "y": 127
              }
            ]
          }
        },
        {
          "src": "idle.gif",
          "type": "gif",
          "loop": true,
          "left": "idle_left.gif"
        }
      ],
      "durationMs": 4000,
      "src": "greeting.gif",
      "type": "gif",
      "loop": false,
      "fallback": [
        "placeholder/front.svg",
        "idle.gif"
      ]
    },
    "walk": {
      "label": "走路",
      "candidates": [
        {
          "src": "walk_right.gif",
          "left": "walk_left.gif",
          "type": "gif",
          "loop": true
        },
        {
          "src": "wander.gif",
          "left": "wander_left.gif",
          "type": "gif",
          "loop": true
        },
        {
          "src": "idle.gif",
          "left": "idle_left.gif",
          "type": "gif",
          "loop": true
        },
        {
          "src": "placeholder/front.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": true,
            "blink": true,
            "radius": 7,
            "points": [
              {
                "x": 120,
                "y": 127
              },
              {
                "x": 200,
                "y": 127
              }
            ]
          }
        }
      ],
      "durationMs": 6000,
      "src": "walk_right.gif",
      "type": "gif",
      "loop": true,
      "fallback": [
        "wander.gif",
        "idle.gif",
        "placeholder/front.svg"
      ]
    },
    "enterDoor": {
      "label": "进门",
      "candidates": [
        {
          "src": "back.png",
          "type": "png",
          "loop": true
        },
        {
          "src": "placeholder/back.svg",
          "type": "svg",
          "loop": true,
          "eyes": {
            "overlay": false
          }
        },
        {
          "src": "idle.gif",
          "type": "gif",
          "loop": true,
          "left": "idle_left.gif"
        }
      ],
      "transitionMs": 200,
      "src": "back.png",
      "type": "png",
      "loop": true,
      "fallback": [
        "placeholder/back.svg",
        "idle.gif"
      ]
    }
  },
  "display": {
    "width": 220,
    "height": 220
  }
};
>>>>>>> origin/handoff/scenes-2026-12-04-oliver1234789
