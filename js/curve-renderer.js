// Renders all parametric curves, their optional connectors, and endpoint nodes.
import * as THREE from 'three';

export class CurveRenderer {
  constructor(scene) {
    this.scene = scene;
    this.lines = [];
    this.connectorLine = null;
    this.nodes = null;
    this.nodeGeometry = new THREE.SphereGeometry(0.09, 12, 8);
    this.nodeMaterial = new THREE.MeshBasicMaterial({ color: 0xf07820 });
    this.color = new THREE.Color();
  }

  clear() {
    this.lines.forEach((line) => {
      this.scene.remove(line);
      line.geometry.dispose();
      line.material.dispose();
    });
    this.lines = [];

    if (this.connectorLine) {
      this.scene.remove(this.connectorLine);
      this.connectorLine.geometry.dispose();
      this.connectorLine.material.dispose();
      this.connectorLine = null;
    }
    if (this.nodes) {
      this.scene.remove(this.nodes);
      this.nodes = null;
    }
  }

  dispose() {
    this.clear();
    this.nodeGeometry.dispose();
    this.nodeMaterial.dispose();
  }

  render(curves, samples, activeIndex, showNodes, colorStyle, lineColor, progress = 1) {
    this.clear();
    this.lines = samples.map((sample, index) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(sample.positions, 3));
      geometry.setAttribute(
        'color',
        new THREE.BufferAttribute(new Float32Array(sample.positions.length), 3)
      );
      geometry.computeBoundingSphere();
      const line = new THREE.Line(
        geometry,
        new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false })
      );
      line.visible = curves[index].visible !== false;
      line.renderOrder = index === activeIndex ? 3 : 2;
      this.scene.add(line);
      return line;
    });

    this.updateColors(samples, colorStyle, lineColor);
    this.renderConnectors(curves, samples);
    this.renderNodes(curves, samples, showNodes);
    this.setDrawProgress(progress);
  }

  updateColors(samples, style, lineColor) {
    samples.forEach((sample, index) => {
      const colorAttribute = this.lines[index].geometry.attributes.color;
      let minimumSpeed = Infinity;
      let maximumSpeed = -Infinity;
      sample.speeds.forEach((speed) => {
        minimumSpeed = Math.min(minimumSpeed, speed);
        maximumSpeed = Math.max(maximumSpeed, speed);
      });

      for (let point = 0; point < sample.speeds.length; point += 1) {
        if (style === 'solid') {
          this.color.set(lineColor);
        } else if (style === 'speed') {
          const speedProgress = maximumSpeed > minimumSpeed
            ? (sample.speeds[point] - minimumSpeed) / (maximumSpeed - minimumSpeed)
            : 0.5;
          this.color.setHSL(0.66 - 0.66 * speedProgress, 0.82, 0.5);
        } else {
          this.color.setHSL(point / (sample.speeds.length - 1), 0.85, 0.5);
        }
        colorAttribute.setXYZ(point, this.color.r, this.color.g, this.color.b);
      }
      colorAttribute.needsUpdate = true;
    });
  }

  setVisible(index, visible) {
    if (this.lines[index]) this.lines[index].visible = visible;
  }

  setActiveIndex(index) {
    this.lines.forEach((line, lineIndex) => {
      line.renderOrder = lineIndex === index ? 3 : 2;
    });
  }

  setDrawProgress(progress) {
    this.lines.forEach((line) => {
      const pointCount = line.geometry.attributes.position.count;
      const visiblePoints = progress >= 1
        ? pointCount
        : Math.max(2, Math.floor(progress * (pointCount - 1)) + 1);
      line.geometry.setDrawRange(0, visiblePoints);
    });
    if (this.connectorLine) this.connectorLine.visible = progress >= 1;
    if (this.nodes) this.nodes.visible = progress >= 1 && this.nodes.userData.enabled;
  }

  renderConnectors(curves, samples) {
    const positions = [];
    for (let index = 1; index < curves.length; index += 1) {
      if (curves[index].visible !== false
        && curves[index - 1].visible !== false
        && curves[index].connectToPrevious) {
        positions.push(...samples[index - 1].end, ...samples[index].start);
      }
    }
    if (positions.length === 0) return;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    this.connectorLine = new THREE.LineSegments(
      geometry,
      new THREE.LineBasicMaterial({ color: 0x303943 })
    );
    this.connectorLine.renderOrder = 4;
    this.scene.add(this.connectorLine);
  }

  setNodesVisible(visible) {
    if (this.nodes) {
      this.nodes.userData.enabled = visible;
      this.nodes.visible = visible;
    }
  }

  renderNodes(curves, samples, visible) {
    const positions = [];
    samples.forEach((sample, index) => {
      if (curves[index].visible !== false) positions.push(sample.start, sample.end);
    });
    const uniquePositions = positions.filter((position, index) => (
      positions.findIndex((other) => (
        Math.hypot(
          other[0] - position[0],
          other[1] - position[1],
          other[2] - position[2]
        ) < 1e-4
      )) === index
    ));
    if (uniquePositions.length === 0) return;

    this.nodes = new THREE.InstancedMesh(
      this.nodeGeometry,
      this.nodeMaterial,
      uniquePositions.length
    );
    const transform = new THREE.Object3D();
    uniquePositions.forEach((position, index) => {
      transform.position.set(position[0], position[1], position[2]);
      transform.updateMatrix();
      this.nodes.setMatrixAt(index, transform.matrix);
    });
    this.nodes.instanceMatrix.needsUpdate = true;
    this.nodes.userData.enabled = visible;
    this.nodes.visible = visible;
    this.nodes.renderOrder = 5;
    this.scene.add(this.nodes);
  }
}
