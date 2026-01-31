import 'package:expressions/expressions.dart';
import 'quantity.dart';
import 'matrix.dart';

class MathEvaluator extends ExpressionEvaluator {
  const MathEvaluator();

  @override
  dynamic evalBinaryExpression(
    BinaryExpression expression,
    Map<String, dynamic> context,
  ) {
    var left = eval(expression.left, context);
    var right = eval(expression.right, context);

    if (expression.operator == '+') {
      if (left is Quantity) return left + right;
      if (left is num && right is Quantity) return right + left; // Commutative
      // Matrix + Matrix?
      if (left is List && right is List) {
        // Element-wise addition? Or concat?
        // Math convention: Element-wise.
        // Prog convention: Concat.
        // Let's do Concat for "List", Element-wise for "Matrix"?
        // Hard to distinguish unless we check dim.
        return [...left, ...right];
      }
      return (left as dynamic) + (right as dynamic);
    }

    if (expression.operator == '-') {
      if (left is Quantity) return left - right;
      if (left is num && right is Quantity)
        return Quantity(
          (left - right.value),
          right.unit,
        ); // Ambiguous: 10 - 10kg.
      return (left as dynamic) - (right as dynamic);
    }

    if (expression.operator == '*') {
      if (left is Quantity) return left * right;
      if (left is num && right is Quantity) return right * left; // Commutative

      // Matrix Multiplication Parity
      if (left is List && right is List) {
        try {
          return Matrix.matmul(left, right);
        } catch (e) {
          // Not valid matrices? Falback to error or something?
          throw Exception("Matrix Multiplication Failed: $e");
        }
      }
      return (left as dynamic) * (right as dynamic);
    }

    if (expression.operator == '/') {
      if (left is Quantity) return left / right;
      // num / Quantity = 10 / 2m = 5/m?
      return (left as dynamic) / (right as dynamic);
    }

    // Fallback to standard
    return super.evalBinaryExpression(expression, context);
  }

  // We can override other methods if needed, e.g. CallExpression for better error messages
}
