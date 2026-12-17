import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';

/// The body of a [NestedScrollView] whose pinned header sliver sits inside a
/// [SliverOverlapAbsorber]: pads [child] at the top by the height the pinned
/// bar covers, so the body starts in view whatever scrolls inside it. One
/// padding for the whole body, instead of a [SliverOverlapInjector] in every
/// list.
///
/// Like the injector it is a render object that listens to the handle: the
/// handle changes during layout, after the absorber has been laid out and
/// before the body is. When the header fills the screen and leaves the body
/// less room than the bar covers, the child gets no height (nothing overflows).
class AbsorbedOverlapPadding extends SingleChildRenderObjectWidget {
  const AbsorbedOverlapPadding({super.key, required Widget super.child});

  @override
  RenderObject createRenderObject(BuildContext context) => _RenderOverlapPadding(NestedScrollView.sliverOverlapAbsorberHandleFor(context));

  @override
  void updateRenderObject(BuildContext context, RenderObject renderObject) =>
      (renderObject as _RenderOverlapPadding).handle = NestedScrollView.sliverOverlapAbsorberHandleFor(context);
}

class _RenderOverlapPadding extends RenderShiftedBox {
  _RenderOverlapPadding(this._handle) : super(null);

  SliverOverlapAbsorberHandle _handle;

  set handle(SliverOverlapAbsorberHandle value) {
    if (identical(value, _handle)) return;
    if (attached) _handle.removeListener(markNeedsLayout);
    _handle = value;
    if (attached) {
      _handle.addListener(markNeedsLayout);
      markNeedsLayout();
    }
  }

  double get _top => _handle.layoutExtent ?? 0;

  @override
  void attach(PipelineOwner owner) {
    super.attach(owner);
    _handle.addListener(markNeedsLayout);
  }

  @override
  void detach() {
    _handle.removeListener(markNeedsLayout);
    super.detach();
  }

  @override
  void performLayout() {
    final top = _top;
    final child = this.child;
    if (child == null) {
      size = constraints.constrain(Size(0, top));
      return;
    }
    child.layout(constraints.deflate(EdgeInsets.only(top: top)), parentUsesSize: true);
    (child.parentData! as BoxParentData).offset = Offset(0, top);
    size = constraints.constrain(Size(child.size.width, top + child.size.height));
  }

  @override
  double computeMinIntrinsicHeight(double width) => _top + (child?.getMinIntrinsicHeight(width) ?? 0);

  @override
  double computeMaxIntrinsicHeight(double width) => _top + (child?.getMaxIntrinsicHeight(width) ?? 0);

  @override
  double computeMinIntrinsicWidth(double height) => child?.getMinIntrinsicWidth(height) ?? 0;

  @override
  double computeMaxIntrinsicWidth(double height) => child?.getMaxIntrinsicWidth(height) ?? 0;
}
