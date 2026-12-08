import { removeBackground } from '@imgly/background-removal';
window.AuraBG = {
  remove: function (src, publicPath, model) {
    return removeBackground(src, { publicPath: publicPath, model: model || 'small', proxyToWorker: false, output: { format: 'image/png', quality: 0.9 } });
  }
};
