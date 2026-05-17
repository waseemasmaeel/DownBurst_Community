/**
 * AriaDash — Charts Module
 * Speed history line chart + session donut
 */

class SpeedChart {
  constructor(canvasId) {
    this.canvas = document.getElementById(canvasId);
    this.history = { dl: new Array(60).fill(0), ul: new Array(60).fill(0) };
    this.chart = null;
    this._init();
  }

  _init() {
    const ctx = this.canvas.getContext('2d');
    this.chart = new Chart(ctx, {
      type: 'line',
      data: {
        labels: new Array(60).fill(''),
        datasets: [
          {
            label: 'Download',
            data: [...this.history.dl],
            borderColor: '#2563eb',
            backgroundColor: 'rgba(37,99,235,0.08)',
            borderWidth: 1.5,
            pointRadius: 0,
            fill: true,
            tension: 0.4
          },
          {
            label: 'Upload',
            data: [...this.history.ul],
            borderColor: '#16a34a',
            backgroundColor: 'rgba(22,163,74,0.06)',
            borderWidth: 1.5,
            pointRadius: 0,
            fill: true,
            tension: 0.4
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: { intersect: false, mode: 'index' },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: ctx => ctx.dataset.label + ': ' + Fmt.speed(ctx.raw * 1024)
            }
          }
        },
        scales: {
          x: { display: false },
          y: {
            display: true,
            min: 0,
            ticks: {
              maxTicksLimit: 4,
              color: '#9ca3af',
              font: { size: 10 },
              callback: v => Fmt.speed(v * 1024)
            },
            grid: { color: 'rgba(0,0,0,0.05)' },
            border: { display: false }
          }
        }
      }
    });
  }

  push(dlBytes, ulBytes) {
    this.history.dl.push(dlBytes / 1024);
    this.history.ul.push(ulBytes / 1024);
    if (this.history.dl.length > 60) { this.history.dl.shift(); this.history.ul.shift(); }
    this.chart.data.datasets[0].data = [...this.history.dl];
    this.chart.data.datasets[1].data = [...this.history.ul];
    this.chart.update('none');
  }

  reset() {
    this.history = { dl: new Array(60).fill(0), ul: new Array(60).fill(0) };
    this.chart.data.datasets[0].data = [...this.history.dl];
    this.chart.data.datasets[1].data = [...this.history.ul];
    this.chart.update('none');
  }
}

class SessionDonut {
  constructor(canvasId) {
    this.canvas = document.getElementById(canvasId);
    this.chart = null;
    this._init();
  }

  _init() {
    const ctx = this.canvas.getContext('2d');
    this.chart = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: ['Active', 'Waiting', 'Complete', 'Error'],
        datasets: [{
          data: [0, 0, 0, 0],
          backgroundColor: ['#2563eb', '#d97706', '#16a34a', '#dc2626'],
          borderWidth: 0,
          hoverOffset: 4
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '72%',
        animation: { duration: 400 },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: { label: ctx => ctx.label + ': ' + ctx.raw }
          }
        }
      }
    });
  }

  update(active, waiting, complete, error) {
    this.chart.data.datasets[0].data = [active, waiting, complete, error];
    this.chart.update();
  }
}

window.SpeedChart   = SpeedChart;
window.SessionDonut = SessionDonut;
