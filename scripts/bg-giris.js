import { removeBackground } from '@imgly/background-removal';
window.AuraBG = {
  remove: function (src, publicPath) {
    return removeBackground(src, { publicPath: publicPath, model: 'small', proxyToWorker: false, output: { format: 'image/png', quality: 0.9 } });
  }
};
