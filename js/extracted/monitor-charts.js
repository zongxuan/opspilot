// ============================================
// MONITOR CHARTS - ECharts 5 监控图表模块
// ============================================
// Dependencies: ECharts 5 (需要通过 CDN 或本地引入)
// 功能: CPU/内存/磁盘I/O/网络流量图表，支持多主机对比

// 图表实例缓存
const chartInstances = {};

// 图表响应用监听器
const resizeListeners = {};

// 图表配置
const chartConfig = {
  // 主题色
  colors: {
    cpu: '#3b82f6',      // 蓝色
    memory: '#22c55e',   // 绿色
    disk: '#f59e0b',     // 橙色
    network: '#a855f7', // 紫色
    cpu2: '#60a5fa',
    memory2: '#4ade80',
    disk2: '#fbbf24',
    network2: '#c084fc'
  },
  // 网格配置
  grid: {
    left: '3%',
    right: '4%',
    bottom: '3%',
    top: '10%',
    containLabel: true
  },
  // 时间轴格式化
  timeFormat: {
    hour: '{HH}:{mm}',
    day: '{MM}-{dd} {HH}:{mm}',
    week: '{MM}-{dd}'
  }
};

// ============================================
// P0: ECharts 实例追踪与清理
// ============================================

/**
 * 追踪图表实例和监听器
 */
function trackChartInstance(containerId, chart) {
  // 移除旧的监听器
  if (resizeListeners[containerId]) {
    window.removeEventListener('resize', resizeListeners[containerId]);
  }
  
  // 添加新的 resize 监听器
  const listener = () => {
    if (chart && !chart.isDisposed()) {
      chart.resize();
    }
  };
  
  window.addEventListener('resize', listener);
  resizeListeners[containerId] = listener;
  
  chartInstances[containerId] = chart;
}

/**
 * P0: 安全销毁图表（带 null 检查）
 */
function disposeChart(containerId) {
  const chart = chartInstances[containerId];
  
  if (chart) {
    // 检查是否已 dispose
    try {
      if (!chart.isDisposed()) {
        chart.dispose();
      }
    } catch (e) {
      // 忽略错误
    }
    
    // 移除 resize 监听器
    if (resizeListeners[containerId]) {
      window.removeEventListener('resize', resizeListeners[containerId]);
      delete resizeListeners[containerId];
    }
    
    delete chartInstances[containerId];
  }
}

/**
 * P0: 安全创建/更新图表（带 null 检查）
 */
function getOrCreateChart(containerId, options) {
  let chart = chartInstances[containerId];
  
  // 如果已存在，先检查是否已 dispose
  if (chart) {
    try {
      if (chart.isDisposed()) {
        chart = null;
      }
    } catch (e) {
      chart = null;
    }
  }
  
  // 如果不存在，创建新的
  if (!chart) {
    const container = document.getElementById(containerId);
    if (!container) {
      console.warn(`Chart container not found: ${containerId}`);
      return null;
    }
    
    try {
      chart = echarts.init(container);
      trackChartInstance(containerId, chart);
    } catch (e) {
      console.error(`Failed to init chart ${containerId}:`, e);
      return null;
    }
  }
  
  // 设置选项
  if (chart && !chart.isDisposed()) {
    chart.setOption(options);
  }
  
  return chart;
}

// ============================================
// 初始化图表
// ============================================

/**
 * 初始化折线图
 * @param {string} containerId - 容器 DOM ID
 * @param {Object} options - 图表选项
 * @returns {Object} ECharts 实例
 */
function initLineChart(containerId, options = {}) {
  // P0: 销毁已存在的实例
  disposeChart(containerId);
  
  const container = document.getElementById(containerId);
  if (!container) {
    console.warn(`Chart container not found: ${containerId}`);
    return null;
  }

  try {
    const chart = echarts.init(container);
    trackChartInstance(containerId, chart);

    const defaultOptions = {
      animation: true,
      animationDuration: 500,
      grid: chartConfig.grid,
      // P1: 添加图表缩放/拖拽功能
      dataZoom: [
        {
          type: 'inside',
          start: 0,
          end: 100,
          zoomOnMouseWheel: true,
          moveOnMouseMove: true
        },
        {
          type: 'slider',
          start: 0,
          end: 100,
          height: 20,
          bottom: 5,
          borderColor: 'rgba(255, 255, 255, 0.1)',
          backgroundColor: 'rgba(30, 30, 46, 0.8)',
          fillerColor: 'rgba(59, 130, 246, 0.2)',
          handleStyle: {
            color: '#3b82f6',
            borderColor: '#3b82f6'
          },
          textStyle: {
            color: '#64748b'
          }
        }
      ],
      tooltip: {
        trigger: 'axis',
        backgroundColor: 'rgba(18, 18, 26, 0.95)',
        borderColor: 'rgba(255, 255, 255, 0.08)',
        borderWidth: 1,
        textStyle: {
          color: '#f8fafc',
          fontSize: 12
        },
        axisPointer: {
          type: 'cross',
          lineStyle: {
            color: 'rgba(255, 255, 255, 0.2)'
          }
        }
      },
      legend: {
        show: options.showLegend !== false,
        right: 0,
        top: 0,
        textStyle: {
          color: '#94a3b8',
          fontSize: 12
        },
        itemWidth: 16,
        itemHeight: 8,
        itemGap: 16
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        axisLine: {
          lineStyle: { color: 'rgba(255, 255, 255, 0.08)' }
        },
        axisLabel: {
          color: '#64748b',
          fontSize: 11
        },
        splitLine: {
          show: false
        },
        data: []
      },
      yAxis: {
        type: 'value',
        min: 0,
        max: 100,
        axisLine: {
          show: false
        },
        axisLabel: {
          color: '#64748b',
          fontSize: 11,
          formatter: '{value}%'
        },
        splitLine: {
          lineStyle: {
            color: 'rgba(255, 255, 255, 0.04)'
          }
        }
      },
      series: []
    };

    const mergedOptions = deepMerge(defaultOptions, options);
    chart.setOption(mergedOptions);

    return chart;
  } catch (e) {
    console.error(`Failed to init line chart ${containerId}:`, e);
    return null;
  }
}

/**
 * 初始化仪表盘图表
 * @param {string} containerId - 容器 DOM ID
 * @param {Object} options - 图表选项
 */
function initGaugeChart(containerId, options = {}) {
  // P0: 销毁已存在的实例
  disposeChart(containerId);
  
  const container = document.getElementById(containerId);
  if (!container) return null;

  try {
    const chart = echarts.init(container);
    trackChartInstance(containerId, chart);

    const defaultOptions = {
      series: [{
        type: 'gauge',
        startAngle: 200,
        endAngle: -20,
        min: 0,
        max: 100,
        splitNumber: 10,
        itemStyle: {
          color: options.color || '#3b82f6'
        },
        progress: {
          show: true,
          width: 12
        },
        pointer: {
          show: false
        },
        axisLine: {
          lineStyle: {
            width: 12,
            color: [[1, 'rgba(255, 255, 255, 0.08)']]
          }
        },
        axisTick: {
          show: false
        },
        splitLine: {
          show: false
        },
        axisLabel: {
          show: false
        },
        anchor: {
          show: false
        },
        title: {
          show: false
        },
        detail: {
          valueAnimation: true,
          fontSize: 28,
          fontWeight: 700,
          fontFamily: 'var(--font-mono)',
          offsetCenter: [0, 0],
          formatter: '{value}%',
          color: '#f8fafc'
        },
        data: [{ value: 0 }]
      }]
    };

    chart.setOption(deepMerge(defaultOptions, options));
    return chart;
  } catch (e) {
    console.error(`Failed to init gauge chart ${containerId}:`, e);
    return null;
  }
}

// ============================================
// CPU 使用率图表
// ============================================

/**
 * 创建 CPU 使用率图表
 * @param {string} containerId - 容器 ID
 * @param {Array} hosts - 主机数据数组 [{name, data: [{time, value}]}]
 */
function createCpuChart(containerId, hosts = []) {
  const hostColors = [chartConfig.colors.cpu, chartConfig.colors.cpu2];
  
  const series = hosts.map((host, index) => ({
    name: host.name || `主机${index + 1}`,
    type: 'line',
    smooth: true,
    symbol: 'none',
    lineStyle: {
      width: 2,
      color: hostColors[index % hostColors.length]
    },
    areaStyle: {
      color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
        { offset: 0, color: hostColors[index % hostColors.length] + '40' },
        { offset: 1, color: hostColors[index % hostColors.length] + '00' }
      ])
    },
    emphasis: {
      focus: 'series'
    },
    data: host.data || []
  }));

  const times = hosts[0]?.data?.map(d => d.time) || [];

  const chart = initLineChart(containerId, {
    title: {
      text: 'CPU 使用率',
      left: 0,
      top: 0,
      textStyle: {
        color: '#f8fafc',
        fontSize: 14,
        fontWeight: 600
      }
    },
    xAxis: {
      data: times
    },
    yAxis: {
      max: 100,
      axisLabel: { formatter: '{value}%' }
    },
    series
  });

  return chart;
}

// ============================================
// 内存使用率图表
// ============================================

/**
 * 创建内存使用率图表
 * @param {string} containerId - 容器 ID
 * @param {Array} hosts - 主机数据数组
 */
function createMemoryChart(containerId, hosts = []) {
  const hostColors = [chartConfig.colors.memory, chartConfig.colors.memory2];
  
  const series = hosts.map((host, index) => ({
    name: host.name || `主机${index + 1}`,
    type: 'line',
    smooth: true,
    symbol: 'none',
    lineStyle: {
      width: 2,
      color: hostColors[index % hostColors.length]
    },
    areaStyle: {
      color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
        { offset: 0, color: hostColors[index % hostColors.length] + '40' },
        { offset: 1, color: hostColors[index % hostColors.length] + '00' }
      ])
    },
    emphasis: {
      focus: 'series'
    },
    data: host.data || []
  }));

  const times = hosts[0]?.data?.map(d => d.time) || [];

  const chart = initLineChart(containerId, {
    title: {
      text: '内存使用率',
      left: 0,
      top: 0,
      textStyle: {
        color: '#f8fafc',
        fontSize: 14,
        fontWeight: 600
      }
    },
    xAxis: {
      data: times
    },
    yAxis: {
      max: 100,
      axisLabel: { formatter: '{value}%' }
    },
    series
  });

  return chart;
}

// ============================================
// 磁盘 I/O 图表
// ============================================

/**
 * 创建磁盘 I/O 图表
 * @param {string} containerId - 容器 ID
 * @param {Object} data - {read: [{time, value}], write: [{time, value}]}
 */
function createDiskIOChart(containerId, data = { read: [], write: [] }) {
  const times = data.read?.map(d => d.time) || [];

  const chart = initLineChart(containerId, {
    title: {
      text: '磁盘 I/O',
      left: 0,
      top: 0,
      textStyle: {
        color: '#f8fafc',
        fontSize: 14,
        fontWeight: 600
      }
    },
    legend: {
      data: ['读取', '写入']
    },
    xAxis: {
      data: times
    },
    yAxis: {
      axisLabel: { formatter: '{value} MB/s' }
    },
    series: [
      {
        name: '读取',
        type: 'line',
        smooth: true,
        symbol: 'none',
        lineStyle: { width: 2, color: chartConfig.colors.disk },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: chartConfig.colors.disk + '40' },
            { offset: 1, color: chartConfig.colors.disk + '00' }
          ])
        },
        data: data.read?.map(d => d.value) || []
      },
      {
        name: '写入',
        type: 'line',
        smooth: true,
        symbol: 'none',
        lineStyle: { width: 2, color: chartConfig.colors.disk2 },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: chartConfig.colors.disk2 + '40' },
            { offset: 1, color: chartConfig.colors.disk2 + '00' }
          ])
        },
        data: data.write?.map(d => d.value) || []
      }
    ]
  });

  return chart;
}

// ============================================
// 网络流量图表
// ============================================

/**
 * 创建网络流量图表
 * @param {string} containerId - 容器 ID
 * @param {Object} data - {in: [{time, value}], out: [{time, value}]}
 */
function createNetworkChart(containerId, data = { in: [], out: [] }) {
  const times = data.in?.map(d => d.time) || [];

  const chart = initLineChart(containerId, {
    title: {
      text: '网络流量',
      left: 0,
      top: 0,
      textStyle: {
        color: '#f8fafc',
        fontSize: 14,
        fontWeight: 600
      }
    },
    legend: {
      data: ['入站', '出站']
    },
    xAxis: {
      data: times
    },
    yAxis: {
      axisLabel: { formatter: '{value} Mbps' }
    },
    series: [
      {
        name: '入站',
        type: 'line',
        smooth: true,
        symbol: 'none',
        lineStyle: { width: 2, color: chartConfig.colors.network },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: chartConfig.colors.network + '40' },
            { offset: 1, color: chartConfig.colors.network + '00' }
          ])
        },
        data: data.in?.map(d => d.value) || []
      },
      {
        name: '出站',
        type: 'line',
        smooth: true,
        symbol: 'none',
        lineStyle: { width: 2, color: chartConfig.colors.network2 },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: chartConfig.colors.network2 + '40' },
            { offset: 1, color: chartConfig.colors.network2 + '00' }
          ])
        },
        data: data.out?.map(d => d.value) || []
      }
    ]
  });

  return chart;
}

// ============================================
// 实时更新图表数据
// ============================================

/**
 * 更新图表数据
 * @param {string} containerId - 容器 ID
 * @param {Array} seriesData - 系列数据
 */
function updateChartData(containerId, seriesData) {
  const chart = chartInstances[containerId];
  if (!chart) return;

  try {
    if (chart.isDisposed()) return;
  } catch (e) {
    return;
  }

  try {
    const option = chart.getOption();
    
    seriesData.forEach((data, index) => {
      if (option.series[index]) {
        option.series[index].data = data;
      }
    });

    chart.setOption(option);
  } catch (e) {
    console.error(`Failed to update chart ${containerId}:`, e);
  }
}

/**
 * 追加实时数据点
 * @param {string} containerId - 容器 ID
 * @param {string} time - 时间戳
 * @param {Array} values - 各系列的值
 * @param {number} maxPoints - 最大数据点数
 */
function appendChartData(containerId, time, values, maxPoints = 60) {
  const chart = chartInstances[containerId];
  if (!chart) return;

  try {
    if (chart.isDisposed()) return;
  } catch (e) {
    return;
  }

  try {
    const option = chart.getOption();
    
    // 追加时间
    if (option.xAxis && option.xAxis[0]) {
      option.xAxis[0].data.push(time);
      if (option.xAxis[0].data.length > maxPoints) {
        option.xAxis[0].data.shift();
      }
    }

    // 追加数据
    values.forEach((value, index) => {
      if (option.series[index]) {
        option.series[index].data.push(value);
        if (option.series[index].data.length > maxPoints) {
          option.series[index].data.shift();
        }
      }
    });

    chart.setOption(option);
  } catch (e) {
    console.error(`Failed to append chart data ${containerId}:`, e);
  }
}

// ============================================
// 工具函数
// ============================================

/**
 * 深度合并对象
 */
function deepMerge(target, source) {
  const result = { ...target };
  for (const key in source) {
    if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key])) {
      result[key] = deepMerge(target[key] || {}, source[key]);
    } else {
      result[key] = source[key];
    }
  }
  return result;
}

/**
 * P0: 销毁所有图表实例（带 null 检查）
 */
function disposeAllCharts() {
  // 销毁所有实例
  Object.keys(chartInstances).forEach(id => {
    disposeChart(id);
  });
  
  // 清空缓存
  Object.keys(resizeListeners).forEach(id => {
    window.removeEventListener('resize', resizeListeners[id]);
  });
  
  // 清空追踪
  Object.keys(chartInstances).forEach(id => {
    delete chartInstances[id];
  });
  Object.keys(resizeListeners).forEach(id => {
    delete resizeListeners[id];
  });
}

/**
 * 调整所有图表大小（P0: 带 null 检查）
 */
function resizeAllCharts() {
  Object.keys(chartInstances).forEach(id => {
    const chart = chartInstances[id];
    if (chart) {
      try {
        if (!chart.isDisposed()) {
          chart.resize();
        }
      } catch (e) {
        // 已 dispose，忽略
      }
    }
  });
}

// 导出全局函数
window.MonitorCharts = {
  initLineChart,
  initGaugeChart,
  createCpuChart,
  createMemoryChart,
  createDiskIOChart,
  createNetworkChart,
  updateChartData,
  appendChartData,
  disposeChart,
  disposeAllCharts,
  resizeAllCharts,
  // P0: 导出实例集合（用于外部访问）
  chartInstances
};